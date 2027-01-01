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
}

export interface Term {
  id: number;
  key: string;
  label: string;
  value: string;
  quote: string;
  page: number | null;
  /** Position of the quote in the page text. */
  start: number | null;
  end: number | null;
  /** Areas to highlight: [left, top, width, height] as fractions of the page. */
  boxes: [number, number, number, number][];
  /** Why a person should check this term, or null when the quote proves it. */
  review_reason: string | null;
}

export interface ContractDetail extends Contract {
  pages: { number: number; text: string }[];
  terms: Term[];
  not_found: string[];
}

export interface AuditEvent {
  id: number;
  action: string;
  detail: { counterparty?: string; filename?: string; pages?: number; reader?: string; terms?: number; to_review?: number };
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
  return response.status === 204 ? (undefined as T) : response.json();
}

export const api = {
  list: () => request<Contract[]>("/documents"),
  read: (id: string) => request<ContractDetail>(`/documents/${id}`),
  readTerms: (id: string) => request<ContractDetail>(`/documents/${id}/read`, { method: "POST" }),
  remove: (id: string) => request<void>(`/documents/${id}`, { method: "DELETE" }),
  samples: () => request<Contract[]>("/samples", { method: "POST" }),
  audit: () => request<AuditEvent[]>("/audit"),
  upload: (file: File, role: Role, counterparty: string) => {
    const body = new FormData();
    body.append("file", file);
    body.append("role", role);
    body.append("counterparty", counterparty);
    return request<Contract>("/documents", { method: "POST", body });
  },
  pageUrl: (id: string, page: number) => `${base}/documents/${id}/pages/${page}.webp`,
};
