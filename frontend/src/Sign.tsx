import { useEffect, useState, type CSSProperties, type FormEvent } from "react";
import { api, type Contract, type Finding, type Side, type SignCheck } from "./api";
import { Evidence } from "./Evidence";
import { Wire } from "./Wire";

const POLL = 600;
const WHO = { ai: "AI", code: "Code", person: "You" };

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
          // A second look may have found something for a person to check.
          if (next.status === "done") dispatchEvent(new Event("clausechain:changed"));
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
      <Steps check={check} />
      <div>
        {problem}
        {check.status === "choosing" && (
          <Vendors check={check} name={contract.counterparty} busy={busy} onRun={(ids) => act(() => api.runCheck(check.id, ids))} />
        )}
        {check.status !== "choosing" && <Result check={check} busy={busy} onAgain={start} />}
      </div>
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
const keyOf = (item: Finding) => `${item.theirs.document_id} ${item.check}`;

function Result({ check, busy, onAgain }: { check: SignCheck; busy: boolean; onAgain: () => void }) {
  const running = check.status === "running";
  // Rows keep their place while results arrive, then the gaps move to the top.
  const findings = running ? check.findings : [...check.findings].sort((a, b) => ORDER[a.status] - ORDER[b.status]);
  const companies = [...new Set(check.findings.map((item) => item.theirs.document_id))];
  const [view, setView] = useState<"pages" | "graph">("pages");
  const [picked, setPicked] = useState<string>();
  const first = findings.find((item) => item.theirs.document_id === companies[0]);
  const open = picked ?? (!running && first ? keyOf(first) : "");

  return (
    <>
      <div className="verdict" aria-live="polite">
        <h2 className={!running && findings.some((item) => item.status === "gap") ? "urgent" : undefined}>
          {running ? "Checking…" : verdict(findings)}
        </h2>
        <div>
          {running && <Beads check={check} />}
          {check.summary && <p>{check.summary}</p>}
          {check.outdated && (
            <p className="reason">A contract has changed since this check, so these results may be wrong.</p>
          )}
          {!running && <button onClick={onAgain} disabled={busy}>{busy ? "Starting…" : "Check again"}</button>}
        </div>
      </div>
      {!running && !!findings.length && (
        <div className="tabs views">
          <button aria-pressed={view === "pages"} onClick={() => setView("pages")}>Side by side</button>
          <button aria-pressed={view === "graph"} onClick={() => setView("graph")}>Evidence graph</button>
        </div>
      )}
      {view === "graph" && !running && <Evidence check={check} title={verdict(findings)} />}
      {(view === "pages" || running) && companies.map((id) => {
        const items = findings.filter((item) => item.theirs.document_id === id);
        return (
          <section key={id} className="board">
            <div className="heads">
              <h3><small>You promise</small>{items[0]?.yours.company}</h3>
              <h3><small>What backs it</small>{items[0]?.theirs.company}</h3>
            </div>
            <ul>
              {items.map((item, index) => (
                <Link key={item.check} finding={item} place={index} open={open === keyOf(item)} onToggle={(next) => setPicked(next ? keyOf(item) : "none")} />
              ))}
            </ul>
            <div className="feet" aria-hidden="true"><span /><span /></div>
          </section>
        );
      })}
    </>
  );
}

const MEANS = { gap: "Does not hold.", holds: "Holds.", unknown: "Not settled." };

/** One promise and what stands behind it. The thread snaps where it does not hold. */
function Link(props: { finding: Finding; place: number; open: boolean; onToggle: (open: boolean) => void }) {
  const { finding, open } = props;
  return (
    <li className={`link ${finding.status} ${open ? "open" : ""}`} style={{ "--wait": `${props.place * 0.16}s` } as CSSProperties}>
      <button className="ends" aria-expanded={open} onClick={() => props.onToggle(!open)}>
        <span className="end"><small>{finding.title}</small><strong>{valueOf(finding.yours)}</strong></span>
        <span className="between">
          <Wire broken={finding.status === "gap"} live={finding.status === "holds"} />
          <span className="sr-only">{MEANS[finding.status]}</span>
          {finding.amount && <span className="amount"><CountUp value={finding.amount} wait={props.place * 160 + 400} />{finding.amount_label}</span>}
        </span>
        <span className="end"><small>{finding.title}</small><strong>{valueOf(finding.theirs)}</strong></span>
      </button>
      {open && (
        <div className="proofs">
          <Proof side={finding.yours} />
          <div className="meaning">
            <p>{finding.impact}</p>
            {finding.fix && <p><b>Fix:</b> {finding.fix}</p>}
            {finding.impact.includes("To check") && <p><a href="#/review">Open To check</a></p>}
          </div>
          <Proof side={finding.theirs} />
        </div>
      )}
    </li>
  );
}

/** Counts up to an amount. The exact text from the server is always what it ends on. */
function CountUp({ value, wait }: { value: string; wait: number }) {
  const [shown, setShown] = useState(value);
  useEffect(() => {
    setShown(value);
    const digits = value.match(/[\d,]+/)?.[0];
    if (!digits || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const goal = Number(digits.replaceAll(",", ""));
    const began = performance.now() + wait;
    let frame = requestAnimationFrame(function tick(now) {
      const part = Math.min(Math.max((now - began) / 1100, 0), 1);
      const current = Math.round(goal * (1 - (1 - part) ** 4));
      setShown(part < 1 ? value.replace(digits, current.toLocaleString("en-IN")) : value);
      if (part < 1) frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, [value, wait]);
  return <strong><span className="sr-only">{value}</span><span aria-hidden="true">{shown}</span></strong>;
}

/** One bead per check, lit as the results for each vendor arrive. */
function Beads({ check }: { check: SignCheck }) {
  return check.vendors.filter((vendor) => vendor.chosen).map((vendor) => {
    const found = check.findings.filter((item) => item.theirs.document_id === vendor.id);
    return (
      <div key={vendor.id} className="beads" aria-hidden="true">
        {[0, 1, 2, 3, 4].map((index) => <i key={index} className={found[index]?.status} />)}
      </div>
    );
  });
}

const valueOf = (side: Side) => side.value ?? (side.quote ? "Unclear" : "Not found");

function Proof({ side }: { side: Side }) {
  if (!side.quote) return <div className="words"><p className="muted">The contract does not seem to mention this.</p></div>;
  return (
    <div className="words">
      <p><mark>{side.quote}</mark></p>
      <a href={`#/contracts/${side.document_id}/${side.term}`}>Open the contract</a>
    </div>
  );
}

/** The run as one line: neighbouring comparisons are folded into a single stop. */
function Steps({ check }: { check: SignCheck }) {
  const stops: { kind: SignCheck["steps"][number]["kind"]; text: string; count: number }[] = [];
  for (const step of check.steps) {
    const last = stops[stops.length - 1];
    if (step.kind === "code" && last?.kind === "code") last.count += 1;
    else stops.push({ ...step, count: 1 });
  }
  return (
    <section className="steps" aria-label="What the agent did">
      <ol>
        {stops.map((stop, index) => (
          <li key={index} className={stop.kind}>
            <b>{WHO[stop.kind]}</b>
            {stop.count > 1 ? `Ran ${stop.count} comparisons` : stop.text}
          </li>
        ))}
        {check.status === "running" && <li className="working"><b>AI</b>Working…</li>}
        {check.status === "choosing" && <li className="working"><b>You</b>Confirm the vendors</li>}
      </ol>
    </section>
  );
}
