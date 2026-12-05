/* ============================================================
   lib/types.ts
   TypeScript mirrors of the LOCKED contract (schemas.py v1.0) and of
   every response the FastAPI backend returns. If a key changes in the
   Python schema, it changes here — nothing is aliased or guessed.
   ============================================================ */

export type Topic =
  | "deadline" | "budget" | "deliverables" | "features"
  | "content" | "design" | "revisions" | "payment" | "other";

export type Priority = "high" | "medium" | "low";
export type Difficulty = "Low" | "Medium" | "High";

export interface ConfirmedItem {
  id: string;
  requirement: string;
  exact_quote: string;
  speaker: string | null;
}

export interface UnclearItem {
  id: string;
  term: string;
  source_quote: string;
  client_perspective_hint: string;   // always starts with "Probable intent:"
  scope_risk: string;
}

export interface MissingItem {
  id: string;
  topic: Topic;
  status: "To be confirmed";         // locked literal
  description: string;
}

export interface DeliverableItem {
  name: string;
  exact_quote: string;
  client_price: number | null;       // null = the client never wrote a number
}

export interface ClientQuestion {
  question: string;
  priority: Priority;
  linked_missing_ids: string[];
}

export interface AuditMeta {
  model: string;
  schema_version: string;
  source_chars?: number;
  mock?: boolean;
}

/** Exactly the seven keys the contract locks. */
export interface AuditContract {
  confirmed: ConfirmedItem[];
  unclear: UnclearItem[];
  missing: MissingItem[];
  deliverables: DeliverableItem[];
  client_questions: ClientQuestion[];
  validation_warnings: string[];
  meta: AuditMeta;
}

/* ---------- /api/parse-whatsapp ---------- */
export interface WhatsappTurn {
  timestamp: string;
  sender: string;
  text: string;
}
export interface ParsedWhatsapp {
  speakers: string[];
  message_count: number;
  turns: WhatsappTurn[];
  cleaned_text: string;
}

/* ---------- /api/triage ---------- */
export interface DeliverableCost {
  name: string;
  client_price: number | null;
  direct_cost?: number;
  estimated_hours?: number;
}

export interface ProjectTriageItem {
  project_id: string;
  title: string;
  difficulty: Difficulty;
  deadline: string | null;           // ISO date or null
  confirmed_count: number;
  total_scope_items: number;
  deliverables: DeliverableCost[];
}

export interface TriageCostSummary {
  confirmed_quote_total: number;
  direct_costs_total: number;
  net_margin: number;
  unpriced_deliverables_count: number;
}

export interface TriageProject {
  project_id: string;
  title: string;
  difficulty: Difficulty;
  deadline: string;
  days_remaining: number | null;
  total_estimated_hours: number;
  clarity_score_percent: number;
  priority_score: number;
  cost_summary: TriageCostSummary;
  collision_warning: boolean;
}

export interface TriageResponse {
  projects: TriageProject[];
  source?: "payload" | "board";
  weights?: Record<Difficulty, number>;
  collision_rule?: string;
}

/* ---------- /api/recommend-tools ---------- */
export interface ToolRecommendation {
  name: string;
  category: string;
  pricing_tier: string;
  estimated_monthly_cost_usd: number | null;   // null stays null
  cost_note: string;
  match_reason: string;
  matched?: string[];
}
export interface RecommendToolsResponse {
  recommendations: ToolRecommendation[];
  rules?: string[];
  catalog_version?: string;
}

/* ---------- /health ---------- */
export interface HealthResponse {
  status: string;
  mock_mode: boolean;
  build?: string;
  contract?: string;
  db?: string;
  node?: string;
}

/* ---------- the brief the review workspace edits ---------- */
export interface EditableBrief {
  title: string;
  client: string;
  summary: string;
  objective: string;
  audience: string;
  deadline: string;
  budget: string;
  revisions: string;
  content: string;
  hosting: string;
  done: string;
  outOfScope: string;
}

/* ---------- a project saved in LocalStorage ---------- */
export interface SavedProject {
  project_id: string;
  title: string;
  client: string;
  difficulty: Difficulty;
  deadline: string | null;
  confirmed_count: number;
  total_scope_items: number;
  deliverables: DeliverableCost[];
  brief: EditableBrief;
  audit: AuditContract;
  saved_at: number;
}
