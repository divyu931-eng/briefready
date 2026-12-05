import json
import os
import re
import sys
from datetime import date
from pathlib import Path
from typing import Literal, Optional

from fastapi import FastAPI, File, HTTPException, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

# Allow importing Arpan's ai/ files without modifying his internal imports
BASE_DIR = Path(__file__).resolve().parent
AI_DIR = BASE_DIR / "ai"
DATA_DIR = BASE_DIR / "data"
sys.path.insert(0, str(AI_DIR))

from analyze import AnalysisError, analyze_request  # noqa: E402

MOCK_PATH = AI_DIR / "mock_response.json"
TOOLS_PATH = DATA_DIR / "tools_catalog.json"

app = FastAPI(title="BriefReady API", version="1.0.0")

# Allow Divyansh's local Next.js and deployed Vercel frontend
app.add_middleware(
    CORSMiddleware,
    allow_origins=[o for o in [x.strip() for x in (os.environ.get("ALLOWED_ORIGINS") or "*").split(",")] if o],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# ---------------------------------------------------------------------------
# Root — so opening the service URL does not look broken
# ---------------------------------------------------------------------------
@app.get("/")
def root():
    return {
        "service": "BriefReady FastAPI backend",
        "docs": "/docs",
        "health": "/health",
        "routes": ["POST /api/analyze", "POST /api/parse-whatsapp", "POST /api/triage",
                   "POST /api/recommend-tools", "POST /api/tools/advise"],
        "node_backend_note": "The full product (pages, payments, leaderboard) runs on the Node app in server/. This service is the team's Python API.",
    }


# ---------------------------------------------------------------------------
# Health Check
# ---------------------------------------------------------------------------
@app.get("/health")
def health():
    """Honest status: does this deployment actually have a usable key, and is
    it really returning mock data? (The old version could not tell you either.)"""
    key = (os.environ.get("GEMINI_API_KEY") or os.environ.get("GOOGLE_API_KEY") or "").strip()
    mock = os.environ.get("BRIEFREADY_USE_MOCK") == "1"
    try:
        import google.genai  # noqa: F401
        sdk = True
    except Exception:
        sdk = False
    return {
        "status": "ok",
        "service": "briefready-fastapi",
        "mock_mode": mock,
        "gemini_key": bool(key),
        "google_genai_sdk": sdk,
        "live": bool(key) and sdk and not mock,
        "model": os.environ.get("GEMINI_MODEL", "gemini-2.5-flash,gemini-2.0-flash,gemini-1.5-flash"),
        "note": ("mock mode is ON — every audit returns mock_response.json (set BRIEFREADY_USE_MOCK=0)"
                 if mock else
                 "no GEMINI_API_KEY on this server — /api/analyze will return 502 (set it in the host's environment)"
                 if not key else
                 "google-genai is not installed — add it to requirements.txt"
                 if not sdk else
                 "live Gemini audit"),
    }


# ---------------------------------------------------------------------------
# 1. POST /api/analyze (Connects Arpan's AI Agent)
# ---------------------------------------------------------------------------
class AnalyzePayload(BaseModel):
    text: str = Field(..., min_length=1, max_length=50_000)


@app.post("/api/analyze")
async def api_analyze(request: Request):
    """Accepts either {"text": "..."} (JSON) or a raw text/plain body — the same
    two shapes the Node backend accepts, so either frontend works."""
    ctype = (request.headers.get("content-type") or "").lower()
    if "application/json" in ctype:
        try:
            body = await request.json()
        except Exception:
            raise HTTPException(status_code=400, detail="Invalid JSON body.")
        text = str((body or {}).get("text") or "")
    else:
        text = (await request.body()).decode("utf-8", "ignore")
    try:
        AnalyzePayload(text=text)
    except Exception:
        raise HTTPException(status_code=400, detail="Input text cannot be empty.")
    cleaned = text.strip()
    if not cleaned:
        raise HTTPException(status_code=400, detail="Input text cannot be empty.")

    # Skeleton mode: return raw mock_response.json directly so Divyansh can wire UI with any input
    if os.environ.get("BRIEFREADY_USE_MOCK") == "1":
        return json.loads(MOCK_PATH.read_text(encoding="utf-8"))

    try:
        return analyze_request(cleaned)
    except AnalysisError as err:
        raise HTTPException(status_code=502, detail=str(err))
    except Exception:
        # Never leak stack traces or API keys to the client
        raise HTTPException(status_code=502, detail="Unexpected error during AI analysis.")


# ---------------------------------------------------------------------------
# 2. POST /api/parse-whatsapp (Android & iOS .txt Export Parser)
# ---------------------------------------------------------------------------
# Matches:
#   Android: 12/03/26, 10:15 am - Client: Hello
#   iOS:     [12/03/26, 10:15:22 AM] Client: Hello
WA_LINE_RE = re.compile(
    r"^(?:\[)?(\d{1,2}/\d{1,2}/\d{2,4},?\s+\d{1,2}:\d{2}(?::\d{2})?(?:\s?[apAP][mM])?)(?:\])?(?:\s-\s|\s)([^:]+):\s(.*)$"
)

SYSTEM_PHRASES = (
    "messages and calls are end-to-end encrypted",
    "<media omitted>",
    "image omitted",
    "video omitted",
    "audio omitted",
    "this message was deleted",
    "you deleted this message",
)


@app.post("/api/parse-whatsapp")
async def api_parse_whatsapp(file: UploadFile = File(...)):
    if not file.filename or not file.filename.lower().endswith(".txt"):
        raise HTTPException(
            status_code=400,
            detail="Unsupported file type. Please upload an exported WhatsApp .txt file.",
        )

    raw_bytes = await file.read()
    if not raw_bytes:
        raise HTTPException(status_code=400, detail="Uploaded file is empty.")
    if len(raw_bytes) > 2_000_000:  # 2 MB cap
        raise HTTPException(status_code=413, detail="File too large. Maximum size is 2 MB.")

    try:
        content = raw_bytes.decode("utf-8-sig")
    except UnicodeDecodeError:
        content = raw_bytes.decode("latin-1", errors="ignore")

    turns: list[dict] = []
    speakers: set[str] = set()

    for line in content.splitlines():
        line = line.strip()
        if not line:
            continue

        match = WA_LINE_RE.match(line)
        if match:
            timestamp, sender, message = match.group(1), match.group(2).strip(), match.group(3).strip()
            if any(p in message.lower() for p in SYSTEM_PHRASES):
                continue
            speakers.add(sender)
            # Group consecutive messages by the same speaker
            if turns and turns[-1]["sender"] == sender:
                turns[-1]["text"] += f"\n{message}"
            else:
                turns.append({"timestamp": timestamp, "sender": sender, "text": message})
        elif turns:
            # Multi-line continuation of the previous message
            if not any(p in line.lower() for p in SYSTEM_PHRASES):
                turns[-1]["text"] += f"\n{line}"

    if not turns:
        raise HTTPException(
            status_code=422,
            detail="Could not parse WhatsApp messages. Ensure this is a standard WhatsApp .txt export.",
        )

    cleaned_text = "\n".join(f"{t['sender']}: {t['text']}" for t in turns)
    return {
        "speakers": sorted(speakers),
        "message_count": len(turns),
        "turns": turns,
        "cleaned_text": cleaned_text,
    }


# ---------------------------------------------------------------------------
# 3. POST /api/triage (Deterministic Cost Accounting + Multi-Project Triage)
# ---------------------------------------------------------------------------
DIFFICULTY_WEIGHTS = {"Low": 1.0, "Medium": 1.5, "High": 2.0}


class DeliverableCost(BaseModel):
    name: str
    client_price: Optional[float] = Field(default=None, ge=0)
    direct_cost: Optional[float] = Field(default=0.0, ge=0)
    estimated_hours: Optional[float] = Field(default=0.0, ge=0)


class ProjectTriageItem(BaseModel):
    project_id: str
    title: str
    difficulty: Literal["Low", "Medium", "High"] = "Medium"
    deadline: Optional[date] = None
    confirmed_count: int = Field(default=0, ge=0)
    total_scope_items: int = Field(default=0, ge=0)
    deliverables: list[DeliverableCost] = Field(default_factory=list)


class TriageRequest(BaseModel):
    projects: list[ProjectTriageItem]


@app.post("/api/triage")
def api_triage(req: TriageRequest):
    today = date.today()
    scored_projects = []

    for proj in req.projects:
        confirmed_quote = 0.0
        direct_costs = 0.0
        total_hours = 0.0
        unpriced_count = 0

        for d in proj.deliverables:
            if d.client_price is None:
                unpriced_count += 1
            else:
                confirmed_quote += d.client_price
            direct_costs += d.direct_cost or 0.0
            total_hours += d.estimated_hours or 0.0

        net_margin = round(confirmed_quote - direct_costs, 2)
        clarity_score = (
            round((proj.confirmed_count / proj.total_scope_items) * 100)
            if proj.total_scope_items > 0
            else 0
        )

        # Safe days-remaining calculation (prevents division by zero)
        if proj.deadline is None:
            days_remaining = None
            priority_score = 0.0
        else:
            raw_days = (proj.deadline - today).days
            days_remaining = raw_days
            effective_days = max(raw_days, 1)  # Guard against 0 or overdue negative days
            weight = DIFFICULTY_WEIGHTS[proj.difficulty]
            priority_score = round((total_hours * weight) / effective_days, 2)

        scored_projects.append({
            "project_id": proj.project_id,
            "title": proj.title,
            "difficulty": proj.difficulty,
            "deadline": proj.deadline.isoformat() if proj.deadline else "To be confirmed",
            "days_remaining": days_remaining,
            "total_estimated_hours": round(total_hours, 2),
            "clarity_score_percent": clarity_score,
            "priority_score": priority_score,
            "cost_summary": {
                "confirmed_quote_total": round(confirmed_quote, 2),
                "direct_costs_total": round(direct_costs, 2),
                "net_margin": net_margin,
                "unpriced_deliverables_count": unpriced_count,
            },
            "collision_warning": False,
        })

    # Detect schedule collisions: two High-difficulty or >=15h projects within 3 days of each other
    heavy = [
        p for p in scored_projects
        if p["days_remaining"] is not None
        and (p["difficulty"] == "High" or p["total_estimated_hours"] >= 15)
    ]
    for i in range(len(heavy)):
        for j in range(i + 1, len(heavy)):
            if abs(heavy[i]["days_remaining"] - heavy[j]["days_remaining"]) <= 3:
                heavy[i]["collision_warning"] = True
                heavy[j]["collision_warning"] = True

    scored_projects.sort(key=lambda x: x["priority_score"], reverse=True)
    return {"projects": scored_projects}


# ---------------------------------------------------------------------------
# 4. POST /api/recommend-tools (Matches Garvit's tools_catalog.json)
# ---------------------------------------------------------------------------
class ToolRecommendRequest(BaseModel):
    confirmed_deliverables: list[str] = Field(default_factory=list)


@app.post("/api/recommend-tools")
def api_recommend_tools(req: ToolRecommendRequest):
    if not req.confirmed_deliverables:
        return {"recommendations": []}

    catalog = json.loads(TOOLS_PATH.read_text(encoding="utf-8"))
    haystack = " ".join(req.confirmed_deliverables).lower()

    scored = []
    for tool in catalog.get("tools", []):
        matched_signals = [
            sig for sig in tool.get("trigger_signals", [])
            if sig.lower() in haystack or any(w in haystack for w in sig.lower().split() if len(w) > 4)
        ]
        if matched_signals:
            scored.append((len(matched_signals), tool, matched_signals))

    # Sort by strongest match, cap at 3 per catalog rules
    scored.sort(key=lambda x: x[0], reverse=True)
    recommendations = []
    for _, tool, signals in scored[:3]:
        recommendations.append({
            "name": tool["name"],
            "category": tool["category"],
            "pricing_tier": tool["pricing_tier"],
            "estimated_monthly_cost_usd": tool["estimated_monthly_cost_usd"],  # Never invent if null
            "cost_note": tool["cost_note"],
            "match_reason": f"Matched confirmed scope signals: {', '.join(signals[:2])}.",
        })

    return {"recommendations": recommendations}