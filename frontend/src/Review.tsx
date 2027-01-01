import { useEffect, useState, type FormEvent } from "react";
import { api, type Approval, type Decision, type ReviewItem } from "./api";

const HINTS = { text: "", date: "Such as 9 January 2027", number: "", money: "Such as ₹5,00,000" };

export function Review() {
  const [items, setItems] = useState<ReviewItem[]>();
  const [ready, setReady] = useState<Approval[]>([]);
  const [error, setError] = useState("");
  const load = () => Promise.all([api.review(), api.approvals()]).then(
    ([facts, approvals]) => { setItems(facts); setReady(approvals); },
    (reason: Error) => setError(reason.message),
  );
  useEffect(() => void load(), []);

  return (
    <section className="page">
      {error && <p className="error" role="alert">{error}</p>}
      {!items && !error && <p className="muted">Loading…</p>}
      {items?.length === 0 && !ready.length && (
        <p className="muted">Nothing is waiting. Every value in use is backed by its contract or by you.</p>
      )}
      {!!ready.length && (
        <>
          <h2 className="list-title">Ready for your yes</h2>
          <ul className="ready">
            {ready.map((item) => (
              <li key={`${item.kind} ${item.link} ${item.company}`}>
                <a href={item.link}>
                  <small>{item.company}</small>
                  <strong>{item.title}</strong>
                  <span>{item.ask}</span>
                  <b>{item.button} →</b>
                </a>
              </li>
            ))}
          </ul>
        </>
      )}
      {!!items?.length && (
        <>
          <h2 className="list-title">AI is not sure about {items.length === 1 ? "this" : "these"}</h2>
          <ul className="checks">
            {items.map((item) => <Check key={`${item.type}-${item.id}`} item={item} onDone={load} />)}
          </ul>
        </>
      )}
    </section>
  );
}

function Check({ item, onDone }: { item: ReviewItem; onDone: () => Promise<void> }) {
  const [editing, setEditing] = useState(item.value === null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function decide(decision: Decision) {
    setBusy(true);
    setError("");
    try {
      await api.decide(item, decision);
      await onDone();
    } catch (reason) {
      setError((reason as Error).message);
      setBusy(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    decide({ action: "correct", value: String(new FormData(event.currentTarget).get("value")) });
  }

  const row = item.type === "term" ? `term-${item.id}` : `duty-${item.id}`;
  return (
    <li className="check">
      <div>
        <p className="muted">{item.counterparty}</p>
        <h2>{item.value ?? "No value"}</h2>
        <p>{item.label}</p>
      </div>
      <div className="what">
        <p className="reason">{item.reason}</p>
        <blockquote className={item.quote_found ? undefined : "lost"}>{item.quote}</blockquote>
        {item.quote_found && (
          <p><a href={`#/contracts/${item.document_id}/${row}`}>See it in the contract</a></p>
        )}
        {error && <p className="error" role="alert">{error}</p>}
        {editing ? (
          <form onSubmit={submit}>
            <label>
              Correct value{item.unit && ` (${item.unit})`}
              <input name="value" required autoFocus maxLength={300} placeholder={HINTS[item.kind]} />
            </label>
            <button className="primary" disabled={busy}>Save</button>
            {item.value !== null && <button type="button" onClick={() => setEditing(false)}>Cancel</button>}
            {item.value === null && (
              <button type="button" disabled={busy} onClick={() => decide({ action: "remove" })}>{item.value === null ? "It gives no exact value" : "Not in the contract"}</button>
            )}
          </form>
        ) : (
          <div className="actions">
            <button className="primary" disabled={busy} onClick={() => decide({ action: "confirm" })}>This is right</button>
            <button disabled={busy} onClick={() => setEditing(true)}>Correct it</button>
            <button disabled={busy} onClick={() => decide({ action: "remove" })}>{item.value === null ? "It gives no exact value" : "Not in the contract"}</button>
          </div>
        )}
      </div>
    </li>
  );
}
