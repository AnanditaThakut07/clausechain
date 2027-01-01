import { Fragment, useEffect, useLayoutEffect, useRef, useState } from "react";
import { api, type Contract, type ContractDetail, type Obligation, type Source, type Term } from "./api";

/** The promises that are compared, and when the contract ends. The rest waits behind a button. */
const MAIN = ["uptime_percent", "breach_notice_hours", "payment_days", "exit_notice_days", "liability_cap", "expiry_date"];

const READERS = { gemini: "Read by Gemini", groq: "Read by Groq", basic: "Basic reading, without AI" };

const WHO = { us: "You must", them: "They must", both: "Both of you must" };

/** A row in either tab. */
interface Item extends Source {
  rowId: string;
  label: string;
  value?: string;
}

const termItem = (term: Term): Item & { key: string } => ({ ...term, rowId: `term-${term.id}` });
const dutyItem = (duty: Obligation): Item => ({
  ...duty,
  rowId: `duty-${duty.id}`,
  label: duty.summary,
});

interface Props {
  contract: Contract;
  /** Key of a term to open first, when arriving from the timeline. */
  openTerm?: string;
  failed: boolean;
  onRead: () => Promise<ContractDetail>;
  onDelete: () => void;
}

export function Viewer({ contract, openTerm, failed, onRead, onDelete }: Props) {
  const [detail, setDetail] = useState<ContractDetail>();
  const [tab, setTab] = useState<"terms" | "duties">("terms");
  const [selected, setSelected] = useState<string>();
  const [full, setFull] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const body = useRef<HTMLDivElement>(null);

  function show(next: ContractDetail) {
    setDetail(next);
    const all: (Item & { key?: string })[] = [
      ...next.terms.map(termItem),
      ...next.obligations.map(dutyItem),
    ];
    const first =
      (openTerm && all.find((item) => item.rowId === openTerm || item.key === openTerm)) 
      || all.find((item) => item.key === MAIN[0] && !item.review_reason) || all.find((item) => !item.review_reason);
    if (openTerm && first?.key && !MAIN.includes(first.key)) setFull(true);
    setSelected(first?.rowId);
    setTab(first?.rowId.startsWith("duty") ? "duties" : "terms");
  }

  useEffect(() => {
    let current = true;
    api.read(contract.id).then(
      (next) => current && show(next),
      (reason: Error) => current && setError(reason.message),
    );
    return () => { current = false; };
  }, [contract.id]);

  async function readAgain() {
    setBusy(true);
    setError("");
    try {
      const next = await onRead();
      show(next);
      if (next.read_by === "basic" && contract.read_by === "basic") {
        setError("The AI services are still not available. Try again in a few minutes.");
      }
    } catch (reason) {
      setError((reason as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const terms = detail?.terms.map(termItem) ?? [];
  const duties = detail?.obligations ?? [];
  const items = tab === "terms" ? terms : duties.map(dutyItem);
  const term = items.find((item) => item.rowId === selected);
  const proven = terms.filter((item) => !item.review_reason);
  const main = proven.filter((item) => MAIN.includes(item.key));
  const short = main.length > 2 && main.length < proven.length;
  const review = items.filter((item) => item.review_reason);

  function open(next: "terms" | "duties") {
    setTab(next);
    const first = next === "terms" ? main[0] ?? terms[0] : duties[0] && dutyItem(duties[0]);
    setSelected(first?.rowId);
  }

  const group = (title: string, rows: Item[]) =>
    !!rows.length && (
      <>
        {title && <h3>{title}</h3>}
        <ul>
          {rows.map((item) => (
            <Row key={item.rowId} item={item} open={item.rowId === term?.rowId} onOpen={() => setSelected(item.rowId)} />
          ))}
        </ul>
      </>
    );

  return (
    <article className="viewer">
      <header>
        <div>
          <h2>{contract.role === "vendor" ? `What ${contract.counterparty} promises you` : `What you promise ${contract.counterparty}`}</h2>
        </div>
        <div className="actions">
          {(contract.read_by === "basic" || failed) && (
            <button onClick={readAgain} disabled={busy}>{busy ? "Reading…" : "Read with AI"}</button>
          )}
        </div>
      </header>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="reader" ref={body}>
        <section className="terms" aria-label="What the contract says">
          {!contract.read_by && (
            <p className="muted">
              {failed ? "This contract could not be read. Choose “Read with AI” to try again." : "Finding the key terms…"}
            </p>
          )}
          {!!detail?.read_by && (
            <div className="tabs">
              <button aria-pressed={tab === "terms"} onClick={() => open("terms")}>Key facts</button>
              <button aria-pressed={tab === "duties"} onClick={() => open("duties")}>
                Who does what
              </button>
            </div>
          )}
          {group("Check these yourself", review)}
          {tab === "terms" && group("", full || !short ? proven : main)}
          {tab === "terms" && short && (
            <button className="fold" onClick={() => setFull(!full)}>{full ? "Show fewer facts" : `Show all ${proven.length} facts`}</button>
          )}
          {tab === "duties" &&
            (["us", "them", "both"] as const).map((who) => (
              <Fragment key={who}>
                {group(
                  WHO[who],
                  duties.filter((duty) => duty.who === who && !duty.review_reason).map(dutyItem),
                )}
              </Fragment>
            ))}
          {tab === "duties" && !duties.length && <p className="muted">No obligations were found.</p>}
          {tab === "terms" && (full || !short) && !!detail?.not_found.length && (
            <>
              <h3>Not found in this contract</h3>
              <p className="muted">{detail.not_found.join(", ")}</p>
            </>
          )}
          <details className="file">
            <summary>About this file</summary>
            <p>{contract.filename}</p>
            {contract.read_by && <p>{READERS[contract.read_by]}</p>}
            <button onClick={onDelete}>Delete contract</button>
          </details>
        </section>
        <Pages detail={detail} contract={contract} term={term} />
        <Thread container={body} term={term} />
      </div>
    </article>
  );
}

function Row({ item, open, onOpen }: { item: Item; open: boolean; onOpen: () => void }) {
  return (
    <li className={open ? "term open" : "term"}>
      <button onClick={onOpen} aria-expanded={open}>
        <span className={item.value ? undefined : "sentence"}>{item.label}</span>
        {item.value && <strong>{item.value}</strong>}
      </button>
      {open && (
        <div className="proof">
          <blockquote>{item.quote}</blockquote>
          {item.review_reason ? (
            <p className="reason">{item.review_reason} <a href="#/review">Settle it in To check</a></p>
          ) : (
            <p className="muted">
              {item.checked_at ? "Checked by a person" : `Exact words found on page ${item.page}`}
            </p>
          )}
          {item.page && (
            <button
              className="jump"
              onClick={() => document.querySelector(".mark")?.scrollIntoView({ block: "center" })}
            >
              Show in contract
            </button>
          )}
        </div>
      )}
    </li>
  );
}

function Pages({ detail, contract, term }: { detail?: ContractDetail; contract: Contract; term?: Item }) {
  const scroller = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const box = scroller.current;
    const mark = box?.querySelector(".mark");
    if (!box || !mark) return;
    const top = mark.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop;
    const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    box.scrollTo({ top: top - box.clientHeight / 3, behavior: calm ? "auto" : "smooth" });
  }, [term?.rowId, detail]);

  return (
    <div
      className="sheets"
      ref={scroller}
      tabIndex={0}
      role="region"
      aria-label={`${contract.counterparty} contract text`}
    >
      {detail?.pages.map((page) => {
        const here = term?.page === page.number ? term : undefined;
        if (contract.kind === "pdf") {
          return (
            <figure className="sheet" key={page.number}>
              {/* The page is a picture, so screen readers get the extracted text below. */}
              <img src={api.pageUrl(contract.id, page.number)} alt="" loading="lazy" width="1400" height="1980" />
              {here?.boxes.map(([left, top, width, height], index) => (
                <span
                  className="mark"
                  key={`${here.rowId}-${index}`}
                  style={{
                    left: `${left * 100}%`,
                    top: `${top * 100}%`,
                    width: `${width * 100}%`,
                    height: `${height * 100}%`,
                    animationDelay: `${index * 120}ms`,
                  }}
                />
              ))}
              <figcaption className="sr-only">Page {page.number}. {page.text}</figcaption>
            </figure>
          );
        }
        const start = here?.start ?? 0;
        const end = here?.end ?? 0;
        return (
          <div className="sheet text" key={page.number}>
            {page.text.slice(0, start)}
            {here && <mark className="mark">{page.text.slice(start, end)}</mark>}
            {page.text.slice(end)}
          </div>
        );
      })}
    </div>
  );
}

/** The red thread: joins the selected term to the words in the contract that prove it. */
function Thread({ container, term }: { container: React.RefObject<HTMLDivElement | null>; term?: Item }) {
  const line = useRef<SVGPathElement>(null);
  const ends = useRef<SVGGElement>(null);

  useLayoutEffect(() => {
    const box = container.current;
    const path = line.current;
    if (!box || !path) return;

    function draw() {
      const row = box!.querySelector<HTMLElement>(".term.open > button");
      const mark = box!.querySelector<HTMLElement>(".mark");
      const pages = box!.querySelector<HTMLElement>(".sheets");
      const list = box!.querySelector<HTMLElement>(".terms");
      let d = "";
      if (row && mark && pages && list) {
        const origin = box!.getBoundingClientRect();
        const from = row.getBoundingClientRect();
        const to = mark.getBoundingClientRect();
        const view = pages.getBoundingClientRect();
        const listView = list.getBoundingClientRect();
        // When an end is scrolled out of view, the thread runs to the edge it left by.
        const clamp = (y: number, area: DOMRect) =>
          Math.min(Math.max(y, area.top + 8), area.bottom - 8) - origin.top;
        const x1 = from.right - origin.left;
        const y1 = clamp(from.top + from.height / 2, listView);
        const x2 = to.left - origin.left - 4;
        const y2 = clamp(to.top + to.height / 2, view);
        const bend = (x2 - x1) / 2;
        d = `M${x1} ${y1} C${x1 + bend} ${y1} ${x2 - bend} ${y2} ${x2} ${y2}`;
        ends.current?.children[0]?.setAttribute("transform", `translate(${x1} ${y1})`);
        ends.current?.children[1]?.setAttribute("transform", `translate(${x2} ${y2})`);
      }
      path!.setAttribute("d", d);
      ends.current?.toggleAttribute("hidden", !d);
    }

    draw();
    const resize = new ResizeObserver(draw);
    resize.observe(box);
    box.querySelectorAll(".sheet, .terms ul").forEach((item) => resize.observe(item));
    box.addEventListener("scroll", draw, { capture: true, passive: true });
    return () => {
      resize.disconnect();
      box.removeEventListener("scroll", draw, { capture: true });
    };
  });

  return (
    <svg className="thread" aria-hidden="true">
      <path key={term?.rowId} ref={line} pathLength={1} />
      <g ref={ends}><circle r="5" /><circle r="5" /></g>
    </svg>
  );
}
