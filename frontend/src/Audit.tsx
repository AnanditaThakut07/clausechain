import { useEffect, useState } from "react";
import { api, type AuditEvent } from "./api";

const LABELS: Record<string, string> = {
  contract_added: "Contract added",
  contract_deleted: "Contract deleted",
};

const time = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short" });

export function Audit() {
  const [events, setEvents] = useState<AuditEvent[]>();
  const [error, setError] = useState("");
  useEffect(() => {
    api.audit().then(setEvents, (reason: Error) => setError(reason.message));
  }, []);

  return (
    <section className="page">
      <h1>Audit log</h1>
      {error && <p className="error" role="alert">{error}</p>}
      {!events && !error && <p className="muted">Loading…</p>}
      {events?.length === 0 && <p className="muted">Nothing yet. Add a contract and it will be recorded here.</p>}
      {!!events?.length && (
        <div className="table-wrap">
          <table>
            <thead>
              <tr><th>When</th><th>What happened</th><th>Company</th><th>File</th></tr>
            </thead>
            <tbody>
              {events.map((event) => (
                <tr key={event.id}>
                  <td>{time.format(new Date(event.created_at))}</td>
                  <td>{LABELS[event.action] ?? event.action}</td>
                  <td>{event.detail.counterparty}</td>
                  <td>{event.detail.filename}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
