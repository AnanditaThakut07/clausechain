import { useEffect, useState, type FormEvent } from "react";
import { api, type Contract, type Finding, type Side, type SignCheck } from "./api";

const POLL = 600;
const WHO = { ai: "AI", code: "Code" };

export function Sign({ openId }: { openId?: string }) {
  const [contracts, setContracts] = useState<Contract[]>();
  const [error, setError] = useState("");
  useEffect(() => {
    api.list().then(setContracts, (reason: Error) => setError(reason.message));
  }, []);

  const customers = contracts?.filter((item) => item.role === "customer");
  const active = customers?.find((item) => item.id === openId) ?? customers?.[0];

  return (
    <section className="page">
      <h1>Can I sign this?</h1>
      {error && <p className="error" role="alert">{error}</p>}
      {!contracts && !error && <p className="muted">Loading…</p>}
      {customers?.length === 0 && (
        <p className="muted">
          No customer contracts yet. <a href="#/contracts">Add one</a>, along with the vendor contracts behind it.
        </p>
      )}
      {active && (
        <>
          <nav className="picker" aria-label="Customer contract">
            {customers?.map((item) => (
              <a key={item.id} className="button" href={`#/sign/${item.id}`} aria-current={item.id === active.id || undefined}>
                {item.counterparty}
              </a>
            ))}
          </nav>
          <Check key={active.id} contract={active} />
        </>
      )}
    </section>
  );
}

function Check({ contract }: { contract: Contract }) {
  const [check, setCheck] = useState<SignCheck | null>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    api.latestCheck(contract.id).then(setCheck, (reason: Error) => setError(reason.message));
  }, [contract.id]);

  // Follow a running check so each step shows up as it happens.
  useEffect(() => {
    if (check?.status !== "running") return;
    const timer = setTimeout(
      () => api.readCheck(check.id).then(
        (next) => {
          setError("");
          setCheck(next);
        },
        (reason: Error) => {
          setError(reason.message);
          setCheck({ ...check }); // try again
        },
      ),
      POLL,
    );
    return () => clearTimeout(timer);
  }, [check]);

  async function act(action: () => Promise<SignCheck>) {
    setBusy(true);
    setError("");
    try {
      setCheck(await action());
    } catch (reason) {
      setError((reason as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const start = () => act(() => api.startCheck(contract.id));
  const problem = error && <p className="error" role="alert">{error}</p>;
  if (check === undefined) return problem || <p className="muted">Loading…</p>;
  if (check === null) {
    return (
      <div className="ask">
        <h2>Can you keep what you promise {contract.counterparty}?</h2>
        <p>
          ClauseChain finds the vendors this service depends on, then checks uptime, breach notice, payment,
          exit notice and liability against their contracts.
        </p>
        {problem}
        <button className="primary" onClick={start} disabled={busy}>
          {busy ? "Looking at your vendors…" : "Check this contract"}
        </button>
      </div>
    );
  }
  return (
    <div className="signing">
      <div>
        {problem}
        {check.status === "choosing" && (
          <Vendors check={check} name={contract.counterparty} busy={busy} onRun={(ids) => act(() => api.runCheck(check.id, ids))} />
        )}
        {check.status !== "choosing" && <Result check={check} busy={busy} onAgain={start} />}
      </div>
      <Steps check={check} />
    </div>
  );
}

function Vendors(props: { check: SignCheck; name: string; busy: boolean; onRun: (ids: string[]) => void }) {
  const { vendors } = props.check;
  const [chosen, setChosen] = useState(() => vendors.filter((item) => item.suggested).map((item) => item.id));

  function submit(event: FormEvent) {
    event.preventDefault();
    props.onRun(chosen);
  }

  return (
    <form className="vendors" onSubmit={submit}>
      <fieldset>
        <legend>Which vendors does the service for {props.name} depend on?</legend>
        {vendors.map((vendor) => (
          <label key={vendor.id}>
            <input
              type="checkbox"
              checked={chosen.includes(vendor.id)}
              onChange={(event) =>
                setChosen(event.target.checked ? [...chosen, vendor.id] : chosen.filter((id) => id !== vendor.id))
              }
            />
            <span>
              <strong>{vendor.name}</strong>
              {vendor.reason && <span className="muted">{vendor.reason}</span>}
            </span>
          </label>
        ))}
      </fieldset>
      <p className="muted">
        {props.check.used_ai
          ? "The AI suggested these from your contracts. You know your setup, so change anything that is wrong."
          : "The AI could not suggest any right now, so please choose them yourself."}
      </p>
      <button className="primary" disabled={props.busy || !chosen.length}>Run the checks</button>
    </form>
  );
}

function verdict(findings: Finding[]): string {
  const count = (status: Finding["status"]) => findings.filter((item) => item.status === status).length;
  const gaps = count("gap");
  const open = count("unknown");
  if (gaps) return `${gaps} ${gaps === 1 ? "promise is" : "promises are"} not backed`;
  if (open) return `${open} ${open === 1 ? "check needs" : "checks need"} you`;
  return "Your vendors back every promise checked";
}

const ORDER = { gap: 0, unknown: 1, holds: 2 };

function Result({ check, busy, onAgain }: { check: SignCheck; busy: boolean; onAgain: () => void }) {
  const running = check.status === "running";
  const companies = [...new Set(check.findings.map((item) => item.theirs.document_id))];
  return (
    <>
      <div className="verdict" aria-live="polite">
        <h2 className={!running && check.findings.some((item) => item.status === "gap") ? "urgent" : undefined}>
          {running ? "Checking…" : verdict(check.findings)}
        </h2>
        {check.summary && <p>{check.summary}</p>}
        {check.outdated && (
          <p className="reason">A contract has changed since this check, so these results may be wrong.</p>
        )}
        {!running && <button onClick={onAgain} disabled={busy}>{busy ? "Starting…" : "Check again"}</button>}
      </div>
      {companies.map((id) => {
        const items = check.findings.filter((item) => item.theirs.document_id === id);
        // Rows keep their place while results arrive, then the gaps move to the top.
        if (!running) items.sort((a, b) => ORDER[a.status] - ORDER[b.status]);
        return (
          <section key={id} className="against">
            <h3><span>You promise {items[0]?.yours.company}</span><span>{items[0]?.theirs.company} promises you</span></h3>
            <ul>{items.map((item) => <Link key={item.check} finding={item} />)}</ul>
          </section>
        );
      })}
    </>
  );
}

/** One promise and what stands behind it. The thread snaps where it does not hold. */
function Link({ finding }: { finding: Finding }) {
  return (
    <li className={`link ${finding.status}`}>
      <h4>{finding.title}</h4>
      <div className="ends">
        <End side={finding.yours} />
        <svg viewBox="0 0 120 40" preserveAspectRatio="none" aria-hidden="true">
          {finding.status === "gap" ? (
            <>
              <path className="left" d="M0 12H50" />
              <path className="right" d="M70 12H120" />
            </>
          ) : (
            <path d="M0 12H120" />
          )}
        </svg>
        <End side={finding.theirs} />
      </div>
      <div className="meaning">
        <span className="sr-only">
          {{ gap: "Does not hold.", holds: "Holds.", unknown: "Not settled." }[finding.status]}
        </span>
        {finding.amount && <p className="amount"><strong>{finding.amount}</strong> {finding.amount_label}</p>}
        <p>{finding.impact}</p>
        {finding.fix && <p className="fix"><b>Fix:</b> {finding.fix}</p>}
        {finding.impact.includes("To check") && <p><a href="#/review">Open To check</a></p>}
      </div>
    </li>
  );
}

function End({ side }: { side: Side }) {
  const words = <strong>{side.value ?? (side.quote ? "Unclear" : "Not found")}</strong>;
  if (!side.quote) return <span className="end">{words}</span>;
  return (
    <a className="end" href={`#/contracts/${side.document_id}/${side.term}`} title={side.quote}>
      {words}
      <span>See the words</span>
    </a>
  );
}

function Steps({ check }: { check: SignCheck }) {
  return (
    <aside className="steps">
      <h3>What the agent did</h3>
      <ol>
        {check.steps.map((step, index) => (
          <li key={index} className={step.kind}>{step.kind !== "person" && <b>{WHO[step.kind]}</b>} {step.text}</li>
        ))}
        {check.status === "running" && <li className="muted working">Working…</li>}
        {check.status === "choosing" && <li className="muted">Waiting for you to confirm</li>}
      </ol>
    </aside>
  );
}
