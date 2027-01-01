import { useEffect, useState } from "react";
import { api, type AuditEvent, type AuditLog } from "./api";

const LABELS: Record<string, string> = {
  contract_added: "Contract added",
  item_checked: "Checked by a person",
  renewal_decided: "Renewal decided",
  contract_read: "Contract read",
  connections_confirmed: "Connections confirmed",
  contract_checked: "Checked before signing",
  fixes_written: "Safer wording written",
  fix_changed: "Wording updated",
  contract_deleted: "Contract deleted",
  question_asked: "Question asked",
  version_compared: "New version compared",
  version_accepted: "New version accepted",
  version_dropped: "New version dropped",
  notice_read: "Outage message read",
  claim_worked_out: "Claim worked out",
  claim_changed: "Claim updated",
  claim_dropped: "Claim deleted",
};

const READERS: Record<string, string> = { gemini: "Gemini", groq: "Groq", basic: "Basic reading" };

function details({ action, detail }: AuditEvent): string {
  if (action === "item_checked") {
    const from = `${detail.item}: ${detail.before ?? "no value"}`;
    if (detail.decision === "confirm") return `${from}, confirmed`;
    if (detail.decision === "remove") return `${from}, removed`;
    return `${from} changed to ${detail.after}`;
  }
  if (action === "renewal_decided") {
    return { renew: "Let it renew", notice_sent: "Notice sent", undecided: "Decision cleared" }[detail.choice ?? ""] ?? "";
  }
  if (action === "connections_confirmed") return `${detail.connections} on the map`;
  if (action === "fixes_written") return detail.fixes === 1 ? "1 clause" : `${detail.fixes} clauses`;
  if (action === "fix_changed") {
    const now = { draft: "back to draft", approved: "approved by you", sent: "email sent by you", agreed: "agreed" }[detail.decision ?? ""];
    return `${detail.item}: ${detail.before} to ${detail.after}, ${now}`;
  }
  if (action === "question_asked") return `${detail.question} · ${{ proven: "Answered with proof", unproven: "No proven answer", none: "Not in the contracts", advice: "No advice given" }[detail.status ?? ""] ?? ""}`;
  if (action === "version_compared") return `${detail.new_file}: ${detail.changes === 1 ? "1 sentence differs" : `${detail.changes} sentences differ`}`;
  if (action === "version_accepted" || action === "version_dropped") return detail.new_file ?? "";
  if (action === "notice_read") return detail.proven ? "Start and end found" : "Times not proven, so not used";
  if (action === "claim_worked_out") return `${detail.month}: down ${detail.down}. ${detail.amount ? `${detail.amount} to claim` : "Nothing to claim"}`;
  if (action === "claim_changed") {
    const now = { draft: "back to draft", approved: "approved by you", sent: "sent by you", paid: "paid", refused: "refused" }[detail.decision ?? ""];
    return `${detail.month}: ${detail.amount}, ${now}`;
  }
  if (action === "claim_dropped") return detail.month ?? "";
  if (action === "contract_added") return detail.filename ?? "";
  if (action === "contract_checked") return detail.gaps === 1 ? "1 gap found" : `${detail.gaps} gaps found`;
  if (action !== "contract_read") return "";
  return `${READERS[detail.reader ?? ""]}: ${detail.terms} terms, ${detail.obligations} obligations, ${detail.to_review} to check`;
}
const WHO = { you: "You", ai: "AI", code: "Code" } as const;
type Filter = "all" | keyof typeof WHO;
const date = new Intl.DateTimeFormat("en-IN", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
const clock = new Intl.DateTimeFormat("en-IN", { hour: "numeric", minute: "2-digit" });

export function Audit() {
  const [log, setLog] = useState<AuditLog>();
  const [filter, setFilter] = useState<Filter>("all");
  const [error, setError] = useState("");
  useEffect(() => {
    api.audit().then(setLog, (reason: Error) => setError(reason.message));
  }, []);

  const events = log?.events.filter((event) => filter === "all" || event.who === filter) ?? [];
  const days = [...new Set(events.map((event) => date.format(new Date(event.created_at))))];
  const count = (who: Filter) => log?.events.filter((event) => who === "all" || event.who === who).length ?? 0;

  return (
    <section className="page">
      {error && <p className="error" role="alert">{error}</p>}
      {!log && !error && <p className="muted">Loading…</p>}
      {log?.events.length === 0 && <p className="muted">Nothing yet. Add a contract and it will be recorded here.</p>}
      {!!log?.events.length && (
        <div className="log">
          <div className={log.broken.length ? "seal cut" : "seal"}>
            <svg viewBox="0 0 64 28" aria-hidden="true"><rect x="3" y="5" width="34" height="18" rx="9" /><rect x="27" y="5" width="34" height="18" rx="9" /></svg>
            <p>
              <b>{log.broken.length ? `${log.broken.length === 1 ? "1 entry was" : `${log.broken.length} entries were`} changed or removed` : "Nothing in this log was changed"}</b>
              Every entry is sealed to the one before it. Changing one breaks the chain.
            </p>
            <a className="button" href={api.auditUrl} download>Download</a>
          </div>
          <div className="by" role="group" aria-label="Show steps by">
            {(["all", "you", "ai", "code"] as const).map((who) => (
              <button key={who} aria-pressed={filter === who} onClick={() => setFilter(who)}>{who === "all" ? "Everything" : WHO[who]}<b>{count(who)}</b></button>
            ))}
          </div>
          {!events.length && <p className="muted">No steps here yet.</p>}
          {days.map((title) => (
            <section key={title}>
              <h2>{title}</h2>
              <ol>
                {events.filter((event) => date.format(new Date(event.created_at)) === title).map((event) => (
                  <li key={event.id} className={`by-${event.who} ${log.broken.includes(event.id) ? "cut" : ""}`}>
                    <time dateTime={event.created_at}>{clock.format(new Date(event.created_at))}</time>
                    <em>{WHO[event.who]}</em>
                    <p><b>{LABELS[event.action] ?? event.action}</b>{event.detail.counterparty && <span> {event.detail.counterparty}</span>}<small>{details(event)}</small></p>
                    {log.broken.includes(event.id) && <strong>Seal broken here</strong>}
                  </li>
                ))}
              </ol>
            </section>
          ))}
        </div>
      )}
    </section>
  );
}
