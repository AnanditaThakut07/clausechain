import { useEffect, useState } from "react";
import { api, type Claim as Found, type ClaimState } from "./api";
import { duration } from "./Network";

const changed = () => dispatchEvent(new Event("clausechain:changed"));
const day = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "long", year: "numeric" });

/** One real outage: when it was, what it is worth, and the email that asks for it. */
export function Claim({ vendorId, claimId }: { vendorId?: string; claimId?: string }) {
  const [claims, setClaims] = useState<Found[]>();
  const [vendor, setVendor] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    if (!vendorId) { location.hash = "#/map"; return; }
    Promise.all([api.claims(), api.list()]).then(([found, contracts]) => {
      setClaims(found.filter((item) => item.vendor_id === vendorId));
      const name = contracts.find((item) => item.id === vendorId)?.counterparty;
      if (name) setVendor(name);
      else setError("This contract is not in your workspace.");
    }, (reason: Error) => setError(reason.message));
  }, [vendorId]);

  const claim = claims?.find((item) => item.id === claimId);

  /** An outage can fall in two months, so the whole list is loaded again. */
  async function open(next: Found) {
    setClaims((await api.claims()).filter((item) => item.vendor_id === vendorId));
    location.hash = `#/claim/${next.vendor_id}/${next.id}`;
    changed();
  }
  const update = (next: Found) => { setClaims((all) => all?.map((item) => (item.id === next.id ? next : item))); changed(); };
  const remove = (id: string) => { setClaims((all) => all?.filter((item) => item.id !== id)); location.hash = `#/claim/${vendorId}`; changed(); };

  return (
    <section className="page claim">
      {error && <p className="error" role="alert">{error}</p>}
      {!claims && !error && <p className="muted">Loading…</p>}
      {claims && vendor && vendorId && !claim && <When vendorId={vendorId} vendor={vendor} onFound={open} />}
      {claims && !claim && !!claims.length && (
        <div className="earlier">
          <h2>Your claims</h2>
          {claims.map((item) => <a key={item.id} href={`#/claim/${item.vendor_id}/${item.id}`}><b>{item.month}</b>{item.amount ?? "Nothing to claim"}<span>{STATES[item.state]}</span></a>)}
        </div>
      )}
      {claim && <Result key={claim.id} claim={claim} onChange={update} onRemove={remove} />}
    </section>
  );
}

const STATES: Record<ClaimState, string> = { draft: "Not approved yet", approved: "Approved, not sent", sent: "Sent", paid: "Paid", refused: "Refused" };

/** A made-up message about last month, so the example always works. */
function sample(vendor: string): string {
  const today = new Date();
  const date = day.format(new Date(today.getFullYear(), today.getMonth() - 1, 9));
  return `Dear customer,\n\nOn ${date} a power failure stopped servers in our Mumbai region. The service was unavailable from 14:10 to 19:35 IST. We are sorry for the trouble.\n\n${vendor} operations team`;
}

function When({ vendorId, vendor, onFound }: { vendorId: string; vendor: string; onFound: (claim: Found) => Promise<void> }) {
  const [text, setText] = useState("");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [quote, setQuote] = useState("");
  const [typing, setTyping] = useState(false);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  async function read() {
    setBusy("read");
    setError("");
    try {
      const found = await api.readNotice(vendorId, text);
      setStart(found.start?.slice(0, 16) ?? "");
      setEnd(found.end?.slice(0, 16) ?? "");
      setQuote(found.quote ?? "");
      if (found.problem) setError(found.problem);
    } catch (reason) {
      setError((reason as Error).message);
    } finally {
      setTyping(true);
      setBusy("");
    }
  }

  async function work() {
    setBusy("work");
    setError("");
    try {
      await onFound(await api.addClaim(vendorId, start, end));
    } catch (reason) {
      setError((reason as Error).message);
      setBusy("");
    }
  }

  return (
    <div className="when">
      <h2>When was {vendor} down?</h2>
      {!typing ? (
        <>
          <textarea aria-label={`Message from ${vendor}`} rows={7} maxLength={8000} placeholder={`Paste what ${vendor} wrote about the outage`} value={text} onChange={(event) => setText(event.target.value)} />
          <div className="actions">
            {text.trim().length >= 10
              ? <button className="primary" disabled={!!busy} onClick={read}>{busy ? "Reading the message…" : "Find the times"}</button>
              : <button className="primary" onClick={() => setText(sample(vendor))}>Use a sample message</button>}
            <button onClick={() => setTyping(true)}>I know the times</button>
          </div>
        </>
      ) : (
        <form onSubmit={(event) => { event.preventDefault(); void work(); }}>
          {quote && <blockquote>{quote}</blockquote>}
          <div className="span">
            <label>It stopped<input type="datetime-local" required value={start} onChange={(event) => { setStart(event.target.value); if (!end) setEnd(event.target.value); }} /></label>
            <label>It came back<input type="datetime-local" required min={start} value={end} onChange={(event) => setEnd(event.target.value)} /></label>
          </div>
          <p className="muted">India time. Leave out maintenance they told you about in advance, if the contract allows it.</p>
          <div className="actions">
            <button className="primary" disabled={!!busy}>{busy ? "Working it out…" : quote ? "These are right" : "Work out my claim"}</button>
            <button type="button" onClick={() => { setTyping(false); setError(""); }}>Back</button>
          </div>
        </form>
      )}
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  );
}

function Result({ claim, onChange, onRemove }: { claim: Found; onChange: (claim: Found) => void; onRemove: (id: string) => void }) {
  const [body, setBody] = useState(claim.body ?? "");
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState("");
  const [error, setError] = useState("");

  async function act(work: () => Promise<void>) {
    setBusy(true);
    setError("");
    try { await work(); } catch (reason) { setError((reason as Error).message); } finally { setBusy(false); }
  }
  const move = (state: ClaimState) => act(async () => {
    const next = await api.changeClaim(claim.id, { state, ...(claim.state === "draft" ? { body } : {}) });
    setBody(next.body ?? "");
    onChange(next);
  });
  const remove = () => act(async () => { await api.dropClaim(claim.id); onRemove(claim.id); });

  async function copy() {
    try {
      await navigator.clipboard.writeText(`Subject: ${claim.subject}\n\n${body}`);
      setCopied("Copied");
    } catch {
      setCopied("Select the text and copy it");
    }
    setTimeout(() => setCopied(""), 2500);
  }

  const allowed = claim.allowed_minutes;
  const scale = Math.max(claim.minutes, allowed ?? 0) * 1.08;
  const at = (minutes: number) => `${(minutes / scale) * 100}%`;
  const won = claim.state === "paid";
  const mail = `mailto:?subject=${encodeURIComponent(claim.subject)}&body=${encodeURIComponent(body)}`;
  const broken = claim.customers.filter((item) => item.broken);

  return (
    <>
      <div className={`worth ${claim.status} ${won ? "won" : ""}`}>
        <div>
          <strong className="sum">{claim.amount ?? { kept: "Nothing to claim yet", unclear: "The contract does not say" }[claim.status as "kept" | "unclear"]}</strong>
          <p>{{
            owed: won ? `${claim.company} paid you back` : `${claim.company} owes you this for ${claim.month}`,
            late: `The last day to claim this was ${claim.last_day && day.format(new Date(claim.last_day))}. You can still ask.`,
            kept: `${claim.company} stayed within its promise in ${claim.month}. Another outage would add to this.`,
            unclear: `No proven uptime promise, credit or fee was found in the ${claim.company} contract.`,
          }[claim.status]}</p>
        </div>
        {claim.status === "owed" && claim.days_left !== null && (claim.state === "draft" || claim.state === "approved") && (
          <p className="last"><strong>{claim.days_left}</strong>{claim.days_left === 1 ? "day" : "days"} left to claim<small>until {claim.last_day && day.format(new Date(claim.last_day))}</small></p>
        )}
      </div>

      {allowed !== null && (
        <div className="against" role="img" aria-label={`Down for ${claim.down}. Allowed: ${claim.allowed}.`}>
          <div className="track-bar">
            <i className="safe" style={{ width: at(allowed) }} />
            <i className="ran" style={{ width: at(Math.min(claim.minutes, allowed)) }} />
            {claim.minutes > allowed && <i className="past" style={{ left: at(allowed), width: at(claim.minutes - allowed) }} />}
          </div>
          <p><span style={{ left: at(allowed) }}>{duration(allowed)} allowed</span><b style={{ right: `${100 - (claim.minutes / scale) * 100}%` }}>{duration(claim.minutes)} down</b></p>
        </div>
      )}

      {!!claim.sources.length && (
        <p className="proof-links">Proof:
          {claim.sources.map((source) => <a key={source.term} href={`#/contracts/${claim.vendor_id}/${source.term}`} title={source.quote}>{WHAT[source.term] ?? source.label}</a>)}
        </p>
      )}

      {claim.amount && (
        <article className="letter">
          <header>
            <p><span>To</span>{claim.company}</p>
            <p><span>Subject</span>{claim.subject}</p>
          </header>
          <textarea aria-label={`Email to ${claim.company}`} readOnly={claim.state !== "draft"} value={body} rows={16} onChange={(event) => setBody(event.target.value)} />
          <div className="actions">
            {claim.state === "draft" && <button className="primary" disabled={busy || !body.trim()} onClick={() => move("approved")}>Approve this email</button>}
            {claim.state === "approved" && (
              <>
                <button className="primary" onClick={copy}>{copied || "Copy email"}</button>
                {mail.length < 1900 && <a className="button" href={mail}>Open in my email app</a>}
                <button disabled={busy} onClick={() => move("sent")}>I sent it</button>
                <button disabled={busy} onClick={() => move("draft")}>Change it</button>
              </>
            )}
            {claim.state === "sent" && (
              <>
                <button className="primary" disabled={busy} onClick={() => move("paid")}>They paid</button>
                <button disabled={busy} onClick={() => move("refused")}>They refused</button>
                <button disabled={busy} onClick={() => move("approved")}>I have not sent it</button>
              </>
            )}
            {(won || claim.state === "refused") && <><b className={won ? "good" : "bad"}>{won ? "✓ Paid" : "They refused"}</b><button disabled={busy} onClick={() => move("sent")}>Undo</button></>}
            {claim.state === "draft" && <small className="muted">ClauseChain never sends anything for you.</small>}
          </div>
        </article>
      )}
      {error && <p className="error" role="alert">{error}</p>}

      {!!broken.length && (
        <div className="let-down">
          <h2>This outage also broke {broken.length === 1 ? "a promise" : `${broken.length} promises`} you made</h2>
          <ul>{broken.map((item) => <li key={item.document_id}><a href={`#/contracts/${item.document_id}/credit_percent`}>{item.company}</a><b>{item.owed ? `You owe ${item.owed}` : "No credit amount found"}</b></li>)}</ul>
        </div>
      )}
      <div className="actions after">
        {claim.state === "draft" && <a className="button" href={`#/claim/${claim.vendor_id}`}>Add another outage</a>}
        <a className="button" href="#/map">Back to the map</a>
        {claim.state === "draft" && <button className="fold" disabled={busy} onClick={remove}>Delete this claim</button>}
      </div>
    </>
  );
}

const WHAT: Record<string, string> = { uptime_percent: "Uptime promise", credit_percent: "Credit", credit_claim_days: "Last day to claim", monthly_fee: "Your fee", annual_fee: "Your fee" };
