export type Role = "vendor" | "customer";

export interface Contract {
  id: string;
  filename: string;
  counterparty: string;
  role: Role;
  kind: "pdf" | "docx";
  is_sample: boolean;
  page_count: number;
  created_at: string;
  read_by: "gemini" | "groq" | "basic" | null;
  /** Start of the file's fingerprint. It changes when a new version is accepted. */
  file: string;
  /** A made-up new version exists for this sample. */
  sample_version: boolean;
}

/** One sentence of a contract, and where it is. */
export interface Proof {
  quote: string;
  label: string;
  page: number;
  start: number;
  end: number;
  boxes: Source["boxes"];
}

/** One difference between the contract you have and the version they sent back. */
export interface VersionChange {
  id: number;
  kind: "changed" | "added" | "removed";
  clause: string;
  title: string;
  means: string | null;
  term: string | null;
  before: string | null;
  after: string | null;
  better: boolean | null;
  asked: boolean | null;
  wanted: string | null;
  old_text: string | null;
  new_text: string | null;
  page: number | null;
  start: number | null;
  end: number | null;
  boxes: Source["boxes"];
}

export interface Version {
  filename: string;
  kind: "pdf" | "docx";
  file: string;
  pages: { number: number; text: string }[];
  changes: VersionChange[];
  repeated: number;
  missing: { title: string; wanted: string; still: string }[];
  gaps_before: number | null;
  gaps_after: number | null;
  to_check: number;
}

export interface Answer {
  answer: string;
  status: "proven" | "unproven" | "none" | "advice";
  sources: (Proof & { document_id: string; company: string; row: string | null })[];
  not_searched: string[];
}

/** Something found in a contract, with the words that prove it. */
export interface Source {
  id: number;
  quote: string;
  page: number | null;
  /** Position of the quote in the page text. */
  start: number | null;
  end: number | null;
  /** Areas to highlight: [left, top, width, height] as fractions of the page. */
  boxes: [number, number, number, number][];
  /** Why a person should check this, or null when the quote proves it. */
  review_reason: string | null;
  /** When a person settled it, if the contract alone did not prove it. */
  checked_at: string | null;
}

export interface Term extends Source {
  key: string;
  label: string;
  value: string;
}

export interface Obligation extends Source {
  who: "us" | "them" | "both";
  summary: string;
}

export interface TimelineEvent {
  document_id: string;
  kind: "start" | "notice" | "end" | "renewal" | "claim";
  date: string;
  title: string;
  why: string;
  term: string;
  quote: string;
  page: number | null;
  choice: RenewalChoice;
  alert: boolean;
  claim_id: string | null;
}

export type RenewalChoice = "renew" | "notice_sent" | null;

export interface ReviewItem {
  document_id: string;
  counterparty: string;
  type: "term" | "obligation";
  id: number;
  kind: "text" | "date" | "number" | "money";
  unit: string;
  label: string;
  value: string | null;
  quote: string;
  quote_found: boolean;
  reason: string;
}

/** What one contract says about one check, and where. */
export interface Side {
  document_id: string;
  company: string;
  value: string | null;
  term: string;
  quote: string | null;
  page: number | null;
}

export interface Finding {
  check: string;
  title: string;
  status: "gap" | "holds" | "unknown";
  yours: Side;
  theirs: Side;
  impact: string;
  amount: string | null;
  amount_label: string | null;
  fix: string | null;
}

export interface SignCheck {
  id: string;
  document_id: string;
  status: "choosing" | "running" | "done";
  used_ai: boolean;
  vendors: { id: string; name: string; suggested: boolean; reason: string | null; chosen: boolean }[];
  steps: { text: string; kind: "ai" | "code" | "person" }[];
  findings: Finding[];
  summary: string | null;
  outdated: boolean;
}

export type FixState = "draft" | "approved" | "sent" | "agreed";

/** New wording that would close one gap. */
export interface Fix {
  id: number;
  check: string;
  vendor_id: string;
  side: Role;
  company: string;
  old_value: string;
  new_value: string;
  old_quote: string;
  clause: string;
  reason: string;
  why: string | null;
  written_by: "ai" | "template" | "person";
  tries: number;
  state: FixState;
  proof: string[];
}

export interface Letter {
  document_id: string;
  company: string;
  subject: string;
  body: string;
  changes: number;
}

export interface Fixes {
  fixes: Fix[];
  letters: Letter[];
}

export interface MapNode {
  id: string;
  name: string;
  role: Role;
  read: boolean;
  uptime: string | null;
  /** What one month of missed uptime costs under this contract. */
  credit: string | null;
  limit_minutes: number | null;
}

export interface OutageStep {
  after_minutes: number;
  broken: string[];
  owed: string;
  claimable: string;
  amount_missing: string[];
}

export interface VendorOutage {
  vendor_id: string;
  promise_minutes: number | null;
  promise_text: string | null;
  max_minutes: number;
  steps: OutageStep[];
}

export interface ContractMap {
  nodes: MapNode[];
  links: { customer_id: string; vendor_id: string; gaps: string[]; unknown: number }[];
  outages: VendorOutage[];
}

export interface Pair {
  customer_id: string;
  vendor_id: string;
  reason?: string;
}

export type Decision = { action: "confirm" | "remove" } | { action: "correct"; value: string };

export interface Timeline {
  today: string;
  events: TimelineEvent[];
}

export interface ContractDetail extends Contract {
  /** The contract in one sentence. */
  gist: { text: string; written_by: "ai" | "code"; sources: Proof[] } | null;
  pages: { number: number; text: string }[];
  terms: Term[];
  obligations: Obligation[];
  not_found: string[];
}

export type ClaimState = "draft" | "approved" | "sent" | "paid" | "refused";

/** What one vendor owes for its outages in one month. */
export interface Claim {
  id: string;
  vendor_id: string;
  company: string;
  month: string;
  outages: { start: string; end: string; text: string }[];
  status: "owed" | "kept" | "late" | "unclear";
  minutes: number;
  down: string;
  allowed_minutes: number | null;
  allowed: string | null;
  amount: string | null;
  last_day: string | null;
  days_left: number | null;
  customers: { document_id: string; company: string; broken: boolean; owed: string | null }[];
  sources: (Proof & { term: string })[];
  state: ClaimState;
  subject: string;
  body: string | null;
}

/** Something that is ready and waits for the user's yes. */
export interface Approval {
  kind: "wording" | "email" | "version" | "claim";
  title: string;
  company: string;
  ask: string;
  button: string;
  link: string;
}

export interface AuditLog {
  /** Newest first. */
  events: AuditEvent[];
  sealed: number;
  broken: number[];
}

export interface AuditEvent {
  id: number;
  who: "you" | "ai" | "code";
  action: string;
  detail: {
    month?: string; down?: string; amount?: string | null; proven?: boolean;
    question?: string; sources?: number; status?: string; new_file?: string; changes?: number;
    item?: string; decision?: string; before?: string | null; after?: string | null; choice?: string;
    counterparty?: string; filename?: string; pages?: number; reader?: string; terms?: number; obligations?: number; to_review?: number; gaps?: number; connections?: number; fixes?: number };
  created_at: string;
}

/** A random id kept in this browser. It is the only key to this workspace's contracts. */
function workspaceId(): string {
  const saved = localStorage.getItem("clausechain.workspace");
  if (saved) return saved;
  const id = crypto.randomUUID();
  localStorage.setItem("clausechain.workspace", id);
  return id;
}

const base = `/api/workspaces/${workspaceId()}`;

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(base + path, init);
    // The free server sleeps. While it wakes, its host answers with these codes instead.
    for (let wait = 0; !init?.method && [502, 503, 504].includes(response.status) && wait < 20; wait++) {
      await new Promise((done) => setTimeout(done, 3000));
      response = await fetch(base + path, init);
    }
  } catch {
    throw new Error("The server could not be reached. Check your connection and try again.");
  }
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new Error(
      typeof body?.detail === "string"
        ? body.detail
        : "The server did not respond properly. Try again in a minute.",
    );
  }
  // Tell the menu and the guide that their counts may have changed.
  if (init?.method) dispatchEvent(new Event("clausechain:changed"));
  return response.status === 204 ? (undefined as T) : response.json();
}

const json = (body: unknown) => ({
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

/** Send JSON when no answer is needed. */
async function send(method: string, path: string, body: unknown): Promise<void> {
  await request<void>(path, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

export interface Summary {
  to_check: number;
  /** Ready, and waiting for a yes. */
  waiting: number;
  alerts: number;
  /** Entries in the audit log. */
  recorded: number;
  contracts: number;
  unread: number;
  /** Customers with no vendor on the map. */
  unlinked: number;
  read: boolean;
  checked: boolean;
  fixed: boolean;
  decided: boolean;
}

export const api = {
  summary: () => request<Summary>("/summary"),
  review: () => request<ReviewItem[]>("/review"),
  decide: (item: ReviewItem, decision: Decision) =>
    send("POST", `/documents/${item.document_id}/review/${item.type}/${item.id}`, decision),
  chooseRenewal: (event: TimelineEvent, choice: RenewalChoice) =>
    send("PUT", `/documents/${event.document_id}/renewal`, { deadline: event.date, choice }),
  startCheck: (id: string) => request<SignCheck>(`/documents/${id}/check`, { method: "POST" }),
  latestCheck: (id: string) => request<SignCheck | null>(`/documents/${id}/check`),
  readCheck: (id: string) => request<SignCheck>(`/checks/${id}`),
  runCheck: (id: string, vendor_ids: string[]) =>
    request<SignCheck>(`/checks/${id}/run`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ vendor_ids }),
    }),
  fixes: (check: string) => request<Fixes>(`/checks/${check}/fixes`),
  writeFixes: (check: string, one?: { check: string; vendor_id: string; side: Role }) =>
    request<Fixes>(`/checks/${check}/fixes`, one ? { method: "POST", ...json(one) } : { method: "POST" }),
  changeFix: (check: string, id: number, change: { clause?: string; state?: FixState }) =>
    request<Fixes>(`/checks/${check}/fixes/${id}`, { method: "PATCH", ...json(change) }),
  letterSent: (check: string, company: string) =>
    request<Fixes>(`/checks/${check}/letters/${company}/sent`, { method: "POST" }),
  map: () => request<ContractMap>("/map"),
  suggestLinks: () => request<Pair[]>("/map/suggest", { method: "POST" }),
  confirmLinks: (links: Pair[]) =>
    request<ContractMap>("/map/links", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ links }),
    }),
  calendarUrl: `${base}/timeline.ics`,
  list: () => request<Contract[]>("/documents"),
  read: (id: string) => request<ContractDetail>(`/documents/${id}`),
  readTerms: (id: string) => request<ContractDetail>(`/documents/${id}/read`, { method: "POST" }),
  remove: (id: string) => request<void>(`/documents/${id}`, { method: "DELETE" }),
  samples: () => request<Contract[]>("/samples", { method: "POST" }),
  timeline: () => request<Timeline>("/timeline"),
  audit: () => request<AuditLog>("/audit"),
  auditUrl: `${base}/audit.csv`,
  approvals: () => request<Approval[]>("/approvals"),
  claims: () => request<Claim[]>("/claims"),
  readNotice: (vendor: string, text: string) =>
    request<{ start: string | null; end: string | null; quote: string | null; problem: string | null }>(`/documents/${vendor}/notice`, { method: "POST", ...json({ text }) }),
  addClaim: (vendor: string, start: string, end: string) => request<Claim>(`/documents/${vendor}/claims`, { method: "POST", ...json({ start, end }) }),
  changeClaim: (id: string, change: { body?: string; state?: ClaimState }) => request<Claim>(`/claims/${id}`, { method: "PATCH", ...json(change) }),
  dropClaim: (id: string) => request<void>(`/claims/${id}`, { method: "DELETE" }),
  upload: (file: File, role: Role, counterparty: string) => {
    const body = new FormData();
    body.append("file", file);
    body.append("role", role);
    body.append("counterparty", counterparty);
    return request<Contract>("/documents", { method: "POST", body });
  },
  pageUrl: (id: string, page: number, file: string) => `${base}/documents/${id}/pages/${page}.webp?v=${file}`,
  versionUrl: (id: string, page: number, file: string) => `${base}/documents/${id}/version/pages/${page}.webp?v=${file}`,
  version: (id: string) => request<Version | null>(`/documents/${id}/version`),
  addVersion: (id: string, file?: File) => {
    if (!file) return request<Version>(`/documents/${id}/version/sample`, { method: "POST" });
    const body = new FormData();
    body.append("file", file);
    return request<Version>(`/documents/${id}/version`, { method: "POST", body });
  },
  acceptVersion: (id: string) => request<ContractDetail>(`/documents/${id}/version/accept`, { method: "POST" }),
  dropVersion: (id: string) => request<void>(`/documents/${id}/version`, { method: "DELETE" }),
  ask: (question: string) => request<Answer>("/questions", { method: "POST", ...json({ question }) }),
};
