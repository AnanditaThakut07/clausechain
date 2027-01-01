import { useEffect, useState, type CSSProperties, type FormEvent } from "react";
import { api, type Contract, type Finding, type Fix, type Fixes, type Side, type SignCheck } from "./api";
import { FixBox, Letters, type FixActions } from "./Fixes";
import { Evidence } from "./Evidence";
import { Flow, Scale } from "./Scale";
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
          Five promises are compared with your vendors’ contracts: uptime, data breach notice, payment, notice to
          leave, and the most you could owe.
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
      {check.status !== "done" && <Steps check={check} />}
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

function verdict(findings: Finding[], agreed: number): string {
  const count = (status: Finding["status"]) => findings.filter((item) => item.status === status).length;
  const gaps = count("gap") - agreed;
  const open = count("unknown");
  if (gaps) return `${gaps} ${gaps === 1 ? "gap" : "gaps"} to fix`;
  if (open) return `${open} ${open === 1 ? "check needs" : "checks need"} you`;
  return agreed ? "Every gap has an agreed fix" : "You can keep every promise checked";
}

const ORDER = { gap: 0, unknown: 1, holds: 2 };
const keyOf = (item: Finding) => `${item.theirs.document_id} ${item.check}`;

/** Saved wording for each gap, and everything the user can do with it. */
function useFixes(check: SignCheck) {
  const [found, setFound] = useState<Fixes>({ fixes: [], letters: [] });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const ready = check.status === "done";

  useEffect(() => {
    if (ready) api.fixes(check.id).then(setFound, (reason: Error) => setError(reason.message));
    else setFound({ fixes: [], letters: [] });
  }, [check.id, ready]);

  async function act(action: () => Promise<Fixes>): Promise<boolean> {
    setBusy(true);
    setError("");
    try {
      setFound(await action());
      return true;
    } catch (reason) {
      setError((reason as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  }

  const actions: FixActions = {
    busy,
    write: (one) => void act(() => api.writeFixes(check.id, one)),
    change: (fix, change) => act(() => api.changeFix(check.id, fix.id, change)),
    sent: (letter) => act(() => api.letterSent(check.id, letter.document_id)),
  };
  return { ...found, error, actions };
}

function Result({ check, busy, onAgain }: { check: SignCheck; busy: boolean; onAgain: () => void }) {
  const running = check.status === "running";
  const { fixes, letters, error, actions } = useFixes(check);
  const fixOf = (item: Finding) => item.status === "gap" ? fixes.find((fix) => fix.check === item.check && fix.vendor_id === item.theirs.document_id) : undefined;
  /** Approving one clause opens the next one, and the last one leads to the emails. */
  const inOrder: FixActions = {
    ...actions,
    change: async (fix, change) => {
      const done = await actions.change(fix, change);
      if (done && change.state === "approved") {
        const next = findings.find((item) => { const other = fixOf(item); return other && other.id !== fix.id && other.state === "draft"; });
        setPicked(next ? keyOf(next) : "none");
        if (!next) setTimeout(() => document.getElementById("letters")?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
      }
      return done;
    },
    sent: async (letter) => {
      const done = await actions.sent(letter);
      const first = findings.find((item) => { const fix = fixOf(item); return fix?.company === letter.company && fix.state === "approved"; });
      if (done && first) {
        setPicked(keyOf(first));
        document.querySelector(".views")?.scrollIntoView({ behavior: "smooth", block: "start" });
      }
      return done;
    },
  };
  const agreed = fixes.filter((fix) => fix.state === "agreed").length;
  const settled = agreed > 0 && agreed === check.findings.filter((item) => item.status === "gap").length;
  const gaps = check.findings.filter((item) => item.status === "gap").length;
  // Rows keep their place while results arrive, then the gaps move to the top.
  const findings = running ? check.findings : [...check.findings].sort((a, b) => ORDER[a.status] - ORDER[b.status]);
  const companies = [...new Set(check.findings.map((item) => item.theirs.document_id))];
  const [view, setView] = useState<"pages" | "graph">("pages");
  const [picked, setPicked] = useState<string>();
  const first = findings.find((item) => item.theirs.document_id === companies[0]);
  // Rows stay closed until there is new wording to read.
  const open = picked ?? (!running && first && fixes.length ? keyOf(first) : "");

  return (
    <>
      <div className="verdict" aria-live="polite">
        <h2 key={agreed} className={!running && gaps > agreed ? "urgent" : !running && agreed ? "settled" : undefined}>
          {running ? "Checking…" : verdict(findings, agreed)}
        </h2>
        <div>
          {running && <Beads check={check} />}
          {settled ? <p>Put the agreed wording into your contracts before you sign. Then add the new versions and check again.</p> : !running && gaps > 0 && <Flow gaps={gaps} fixes={fixes} />}
          {check.outdated && (
            <p className="reason">A contract has changed since this check, so these results may be wrong.</p>
          )}
          {!running && (
            <div className="actions">
              {gaps > fixes.length && !check.outdated && (
                <button className="primary" onClick={() => actions.write()} disabled={actions.busy}>
                  {actions.busy ? "Writing and checking…" : "Write the fixes for me"}
                </button>
              )}
              {check.outdated && <button className="primary" onClick={onAgain} disabled={busy}>{busy ? "Starting…" : "Check again"}</button>}
            </div>
          )}
          {error && <p className="error" role="alert">{error}</p>}
        </div>
      </div>
      {!running && (
        <details className="how">
          <summary>See how AI checked this</summary>
          <Steps check={check} />
          {check.summary && <p>{check.summary}</p>}
          {!check.outdated && <button onClick={onAgain} disabled={busy}>{busy ? "Starting…" : "Check again"}</button>}
        </details>
      )}
      {!running && !!findings.length && (
        <div className="tabs views">
          <button aria-pressed={view === "pages"} onClick={() => setView("pages")}>Side by side</button>
          <button aria-pressed={view === "graph"} onClick={() => setView("graph")}>Evidence graph</button>
        </div>
      )}
      {view === "graph" && !running && agreed > 0 && <p className="muted before-graph">This graph shows the contracts as they are today, before the agreed changes.</p>}
      {view === "graph" && !running && <Evidence check={check} title={verdict(findings, 0)} />}
      {(view === "pages" || running) && companies.map((id) => {
        const items = findings.filter((item) => item.theirs.document_id === id);
        return (
          <section key={id} className="board">
            <div className="heads">
              <h3>Customer contract<small>{items[0]?.yours.company}</small></h3>
              <h3>Vendor contract<small>{items[0]?.theirs.company}</small></h3>
            </div>
            <ul>
              {items.map((item, index) => (
                <Link key={item.check} finding={item} fix={fixOf(item)} actions={inOrder} place={index} open={open === keyOf(item)} onToggle={(next) => setPicked(next ? keyOf(item) : "none")} />
              ))}
            </ul>
          </section>
        );
      })}
      {!running && <Letters letters={letters} actions={inOrder} />}
    </>
  );
}

type Words = { yours: (name: string) => string; theirs: (name: string) => string; gap: string; holds: string };

/** Each check in everyday words, so a number always says who owes what to whom. */
const PLAIN: Record<string, Words> = {
  uptime: {
    yours: (name) => `You promise ${name}`,
    theirs: (name) => `${name} promises you`,
    gap: "You promise more than your vendor does",
    holds: "Your vendor promises enough",
  },
  breach: {
    yours: (name) => `You must tell ${name} within`,
    theirs: (name) => `${name} must tell you within`,
    gap: "Your vendor can tell you too late",
    holds: "Your vendor must tell you in time",
  },
  payment: {
    yours: (name) => `${name} pays you within`,
    theirs: (name) => `You pay ${name} within`,
    gap: "You pay before you get paid",
    holds: "You get paid in time",
  },
  exit: {
    yours: (name) => `${name} can leave you with notice of`,
    theirs: (name) => `You can leave ${name} with notice of`,
    gap: "Your customer can leave sooner than you can",
    holds: "You can leave as fast as your customer",
  },
  liability: {
    yours: (name) => `You could owe ${name} up to`,
    theirs: (name) => `${name} could owe you up to`,
    gap: "You could owe more than you can recover",
    holds: "Your vendor’s limit covers yours",
  },
};

function headline({ check, status, yours, theirs }: Finding): string {
  if (status === "unknown") {
    if (!yours.quote) return "Your customer’s contract does not seem to say";
    if (!theirs.quote) return "Your vendor’s contract does not seem to say";
    return "A person needs to check this";
  }
  if (status === "holds" && !yours.value) return "You did not promise this";
  return PLAIN[check]![status];
}

/** One check, read left to right: what is wrong, what you promised, what your vendor promised. */
function Link(props: { finding: Finding; fix?: Fix; actions: FixActions; place: number; open: boolean; onToggle: (open: boolean) => void }) {
  const { finding, fix, open } = props;
  const mended = fix?.state === "agreed";
  const plain = PLAIN[finding.check]!;
  return (
    <li className={`link ${mended ? "holds mended" : fix?.state === "sent" ? "asked" : finding.status} ${open ? "open" : ""}`} style={{ "--wait": `${props.place * 0.16}s` } as CSSProperties}>
      <button className="ends" aria-expanded={open} onClick={() => props.onToggle(!open)}>
        <span className="point">
          <small>{finding.title}</small>
          <b>{mended ? `Fixed: ${fix.company} agreed` : headline(finding)}</b>
          {fix && !mended && <span className="stage-of">{STAGE[fix.state]}</span>}
          {finding.amount && !mended && <span className="amount"><CountUp value={finding.amount} wait={props.place * 160 + 400} /> {finding.amount_label}</span>}
        </span>
        <span className="end"><small>{plain.yours(finding.yours.company)}</small><strong><Value side={finding.yours} now={mended && fix.side === "customer" ? fix.new_value : undefined} /></strong></span>
        <span className="between"><Wire key={fix?.state} broken={finding.status === "gap" && !mended && fix?.state !== "sent"} live={finding.status === "holds" || mended} /></span>
        <span className="end"><small>{plain.theirs(finding.theirs.company)}</small><strong><Value side={finding.theirs} now={mended && fix.side === "vendor" ? fix.new_value : undefined} /></strong></span>
        <span className="more">{open ? "Close" : fix ? "See the new wording" : finding.fix ? "See why, and fix it" : "See why"}</span>
      </button>
      {open && (
        <div className="proofs">
          {finding.status !== "unknown" && <Scale finding={finding} />}
          {finding.status === "gap" && <FixBox finding={finding} fix={fix} actions={props.actions} />}
          <details className="how words-fold" open={!fix}>
            <summary>The exact words in both contracts</summary>
            <p>{finding.impact}{finding.impact.includes("To check") && <> <a href="#/review">Open To check</a></>}</p>
            <div><Proof side={finding.yours} /><Proof side={finding.theirs} /></div>
          </details>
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

const STAGE = { draft: "New wording ready", approved: "In your email", sent: "Waiting for their answer", agreed: "" };

function Value({ side, now }: { side: Side; now?: string }) {
  return now ? <><del>{valueOf(side)}</del> <span className="now">{now}</span></> : valueOf(side);
}

const valueOf = (side: Side) => side.value ?? (side.quote ? "Unclear" : "Not found");

function Proof({ side }: { side: Side }) {
  if (!side.quote) return <div className="words"><p className="muted">The contract does not seem to mention this.</p></div>;
  return (
    <div className="words">
      <p><mark>{side.quote}</mark></p>
      <a href={`#/contracts/${side.document_id}/${side.term}`}>Open the contract{side.page ? ` at page ${side.page}` : ""}</a>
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
