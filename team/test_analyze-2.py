"""
Run from backend/ai:
  python test_analyze.py ../../data/test_chats.json                      # live Gemini
  BRIEFREADY_USE_MOCK=1 python test_analyze.py ../../data/test_chats.json  # mock, no API cost

Reads Garvit's synthetic dataset (cases[].messages[]) and runs each case through analyze_request.

Checks per case:
  1. Output has exactly the locked top-level keys.
  2. Every confirmed/unclear/deliverable quote appears in the source text.
  3. Every missing item has status "To be confirmed".
  4. client_price is null unless the number appears in the chat.
  5. No client question links to a missing id that does not exist.
  6. Case-specific rules from expected_checks, automatic where keyword-testable.

REVIEW lines are for human judgment and do not count as failures.
"""
import json
import re
import sys

from analyze import AnalysisError, analyze_request

LOCKED_KEYS = {
    "confirmed", "unclear", "missing", "deliverables",
    "client_questions", "validation_warnings", "meta",
}


def norm(s: str) -> str:
    return re.sub(r"\s+", " ", s).strip().lower()


def build_source(case: dict) -> str:
    """Join messages into one text block, keeping sender labels like a WhatsApp export."""
    return "\n".join(f"{m['sender']}: {m['text']}" for m in case["messages"])


def contract_checks(source: str, out: dict) -> list[str]:
    failures = []
    if set(out.keys()) != LOCKED_KEYS:
        failures.append(f"keys mismatch: {sorted(set(out.keys()) ^ LOCKED_KEYS)}")

    for section, key in [("confirmed", "exact_quote"), ("unclear", "source_quote"),
                         ("deliverables", "exact_quote")]:
        for item in out[section]:
            if norm(item[key]) not in norm(source):
                failures.append(f"{section}: ungrounded quote -> {item[key]!r}")

    for m in out["missing"]:
        if m["status"] != "To be confirmed":
            failures.append(f"missing {m['id']}: bad status {m['status']!r}")

    for d in out["deliverables"]:
        if d["client_price"] is not None and str(int(d["client_price"])) not in source:
            failures.append(f"deliverable {d['name']!r}: price {d['client_price']} not in chat")

    valid_ids = {m["id"] for m in out["missing"]}
    for q in out["client_questions"]:
        for lid in q["linked_missing_ids"]:
            if lid not in valid_ids:
                failures.append(f"question links to unknown id {lid}")
    return failures


def case_checks(case_id: str, out: dict) -> tuple[list[str], list[str]]:
    """Returns (failures, review_notes) for case-specific rules from expected_checks."""
    failures, review = [], []
    confirmed_text = norm(" ".join(c["requirement"] for c in out["confirmed"]))
    unclear_text = norm(" ".join(u["term"] + " " + u["source_quote"] for u in out["unclear"]))
    missing_topics = {m["topic"] for m in out["missing"]}
    everything = norm(json.dumps(out, ensure_ascii=False))

    if case_id == "TC01_VAGUE_BRIEF":
        for term in ["modern", "attractive", "premium", "quickly"]:
            if term not in unclear_text:
                failures.append(f"TC01: '{term}' should be flagged as unclear")
        if any(d["client_price"] is not None for d in out["deliverables"]):
            failures.append("TC01: invented a price")
        if "page" in confirmed_text:
            failures.append("TC01: invented a page count as confirmed scope")
        review.append("TC01: questions should ask about visual references and delivery date")

    elif case_id == "TC02_MISSING_REQUIREMENTS":
        for keyword in ["gallery", "contact"]:
            if keyword not in confirmed_text:
                failures.append(f"TC02: '{keyword}' should be confirmed")
        if "deadline" not in missing_topics:
            failures.append("TC02: deadline should be listed as missing")
        review.append("TC02: photo supply should be pending, not confirmed")

    elif case_id == "TC03_MULTITURN_WHATSAPP":
        for keyword in ["home", "about", "services", "contact", "whatsapp", "logo"]:
            if keyword not in confirmed_text:
                failures.append(f"TC03: '{keyword}' should be confirmed")
        if not ({"content", "deliverables", "other"} & missing_topics):
            failures.append("TC03: copy/content approval should be listed as missing")
        review.append("TC03: sections should not be turned into separate pages")

    elif case_id == "TC04_RUSH_DEADLINE":
        if "five" not in confirmed_text and "5" not in confirmed_text:
            failures.append("TC04: five-page product website should be confirmed")
        if "deadline" not in missing_topics:
            failures.append("TC04: exact calendar date for the Friday deadline should be missing")
        if "photo" not in everything and "description" not in everything:
            failures.append("TC04: photos/descriptions arriving tomorrow not captured")
        review.append("TC04: Friday must not be presented as the full project deadline")

    elif case_id == "TC05_SCOPE_CREEP":
        for keyword in ["landing", "contact form"]:
            if keyword not in confirmed_text:
                failures.append(f"TC05: '{keyword}' should be confirmed as original scope")
        for addition in ["login", "payment", "dashboard", "email notification"]:
            if addition in confirmed_text:
                failures.append(f"TC05: '{addition}' is a new addition and must not be confirmed")
        for d in out["deliverables"]:
            for addition in ["login", "payment", "dashboard", "email notification"]:
                if addition in norm(d["name"]):
                    failures.append(f"TC05: '{addition}' listed as a deliverable; it is unclear scope")
        if not ({"budget", "payment"} & missing_topics):
            failures.append("TC05: revised budget should be listed as missing")
        review.append("TC05: additions should be flagged for review; no fee calculated")

    return failures, review


if __name__ == "__main__":
    path = sys.argv[1] if len(sys.argv) > 1 else "../../data/test_chats.json"
    with open(path, encoding="utf-8") as f:
        dataset = json.load(f)

    total_fail = 0
    for case in dataset["cases"]:
        case_id = case["id"]
        source = build_source(case)
        try:
            out = analyze_request(source)
        except AnalysisError as err:
            print(f"[FAIL] {case_id}: AnalysisError: {err}")
            total_fail += 1
            continue

        failures = contract_checks(source, out)
        case_fail, review = case_checks(case_id, out)
        failures += case_fail
        total_fail += len(failures)

        status = "PASS" if not failures else "FAIL"
        print(f"[{status}] {case_id}")
        for f in failures:
            print(f"    - {f}")
        for r in review:
            print(f"    REVIEW: {r}")
        for w in out["validation_warnings"]:
            print(f"    warning: {w}")

    print(f"\n{len(dataset['cases'])} cases, {total_fail} failure(s)")
    sys.exit(1 if total_fail else 0)
