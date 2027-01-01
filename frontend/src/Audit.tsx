import { useEffect, useState } from "react";
import { api, type AuditEvent } from "./api";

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
};

const time = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short" });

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
  if (action === "question_asked") return `${detail.question} ${{ proven: "Answered with proof", unproven: "No proven answer", none: "Not in the contracts", advice: "No advice given" }[detail.status ?? ""] ?? ""}`;
  if (action === "version_compared") return `${detail.new_file}: ${detail.changes === 1 ? "1 sentence differs" : `${detail.changes} sentences differ`}`;
  if (action === "version_accepted" || action === "version_dropped") return detail.new_file ?? "";
  if (action === "contract_checked") return detail.gaps === 1 ? "1 gap found" : `${detail.gaps} gaps found`;
  if (action !== "contract_read") return "";
  return `${READERS[detail.reader ?? ""]}: ${detail.terms} terms, ${detail.obligations} obligations, ${detail.to_review} to check`;
}

export function Audit() {
  const [events, setEvents] = useState<AuditEvent[]>();
  const [error, setError] = useState("");
  useEffect(() => {
    api.audit().then(setEvents, (reason: Error) => setError(reason.message));
  }, []);

  return (
    <section className="page">
      {error && <p className="error" role="alert">{error}</p>}
      {!events && !error && <p className="muted">Loading…</p>}
      {events?.length === 0 && <p className="muted">Nothing yet. Add a contract and it will be recorded here.</p>}
      {!!events?.length && (
        <div className="table-wrap">
          <table>
            <thead>
              <tr><th>When</th><th>What happened</th><th>Company</th><th>File</th><th>Details</th></tr>
            </thead>
            <tbody>
              {events.map((event) => (
                <tr key={event.id}>
                  <td>{time.format(new Date(event.created_at))}</td>
                  <td>{LABELS[event.action] ?? event.action}</td>
                  <td>{event.detail.counterparty}</td>
                  <td>{event.detail.filename}</td>
                  <td>{details(event)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
