import { Fragment, useEffect, useLayoutEffect, useRef, useState } from "react";
import { api, type Contract, type ContractDetail, type Obligation, type Proof, type Source, type Term, type Version } from "./api";
import { pointedAt } from "./Ask";
import { Changes, NewVersion, rowOf } from "./Changes";

/** The promises that are compared, and when the contract ends, in everyday words. The rest waits behind a button. */
const PLAIN: Record<string, { vendor: string; customer: string }> = {
  uptime_percent: { vendor: "uptime they promise you", customer: "uptime you promise them" },
  breach_notice_hours: { vendor: "to tell you about a data breach", customer: "for you to report a data breach" },
  payment_days: { vendor: "for you to pay them", customer: "for them to pay you" },
  exit_notice_days: { vendor: "notice for you to leave", customer: "notice for them to leave" },
  liability_cap: { vendor: "the most they would pay you", customer: "the most you would owe them" },
  expiry_date: { vendor: "when it ends", customer: "when it ends" },
};
const MAIN = Object.keys(PLAIN);

const READERS = { gemini: "Read by Gemini", groq: "Read by Groq", basic: "Basic reading, without AI" };

const WHO = { us: "You must", them: "They must", both: "Both of you must" };

/** A row in either tab. */
interface Item extends Source {
  rowId: string;
  label: string;
  value?: string;
}

const termItem = (term: Term): Item & { key: string } => ({ ...term, rowId: `term-${term.id}` });
/** Where the sentence stands in the contract. Cards follow the same order, so their strings do not cross. */
const place = (item: Item) => (item.page ?? 1e6) * 1e6 + (item.boxes[0] ? item.boxes[0][1] * 1e5 : item.start ?? 0);
const dutyItem = (duty: Obligation): Item => ({
  ...duty,
  rowId: `duty-${duty.id}`,
  label: duty.summary,
});

const proofItem = (proof: Proof, rowId: string): Item => ({ ...proof, id: 0, rowId, label: proof.label, review_reason: null, checked_at: null });

interface Props {
  contract: Contract;
  /** Key of a term to open first, when arriving from the timeline. */
  openTerm?: string;
  failed: boolean;
  onRead: () => Promise<ContractDetail>;
  onDelete: () => void;
  onReplaced: (next: ContractDetail) => void;
}

type Tab = "terms" | "duties" | "changes";

export function Viewer({ contract, openTerm, failed, onRead, onDelete, onReplaced }: Props) {
  const [detail, setDetail] = useState<ContractDetail>();
  const [tab, setTab] = useState<Tab>("terms");
  const [selected, setSelected] = useState<string>();
  const [full, setFull] = useState(false);
  const [drawn, setDrawn] = useState<string[]>([]); // pages whose picture has arrived
  const [near, setNear] = useState<string>(); // the one under the mouse
  const [version, setVersion] = useState<Version | null>(null);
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
    const answer = openTerm?.startsWith("answer") && pointedAt(contract.id);
    setSelected(answer ? "answer" : first?.rowId);
    setTab(openTerm === "changes" ? "changes" : first?.rowId.startsWith("duty") ? "duties" : "terms");
  }

  useEffect(() => {
    let current = true;
    api.read(contract.id).then(
      (next) => current && show(next),
      (reason: Error) => current && setError(reason.message),
    );
    if (contract.read_by) {
      api.version(contract.id).then((next) => {
        if (!current || !next) return;
        setVersion(next);
        if (openTerm === "changes") setSelected(firstChange(next));
      }, () => undefined);
    }
    return () => { current = false; };
  }, [contract.id]);

  async function act(work: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await work();
    } catch (reason) {
      setError((reason as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const addVersion = (file?: File) => act(async () => {
    const next = await api.addVersion(contract.id, file);
    setVersion(next);
    setSelected(firstChange(next));
  });
  const accept = () => act(async () => {
    const next = await api.acceptVersion(contract.id);
    location.hash = `#/contracts/${contract.id}`;
    onReplaced(next);
  });
  const drop = () => act(async () => {
    await api.dropVersion(contract.id);
    setVersion(null);
    open("terms");
  });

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
  const items = tab === "terms" ? terms : tab === "duties" ? duties.map(dutyItem) : [];
  const gist = detail?.gist?.sources.map((proof, index) => proofItem(proof, `gist-${index}`)) ?? [];
  const pointed = openTerm?.startsWith("answer") ? pointedAt(contract.id) : undefined;
  const answer = pointed && tab === "terms" ? [proofItem(pointed, "answer")] : [];
  const comparing = tab === "changes" && version;
  const changes: Item[] = (version?.changes ?? []).map((change) => ({
    id: change.id, rowId: rowOf(change), label: change.title, quote: change.new_text ?? "",
    page: change.page, start: change.start, end: change.end, boxes: change.boxes, review_reason: null, checked_at: null,
  }));
  const term = (comparing ? changes : [...answer, ...items, ...gist]).find((item) => item.rowId === selected);
  const proven = terms
    .filter((item) => !item.review_reason)
    .map((item) => ({ ...item, label: PLAIN[item.key]?.[contract.role] ?? item.label }))
    .sort((a, b) => place(a) - place(b));
  const main = proven.filter((item) => MAIN.includes(item.key));
  const short = main.length > 2 && main.length < proven.length;
  const review = items.filter((item) => item.review_reason);

  function open(next: Tab) {
    setTab(next);
    if (next === "changes") return setSelected(version ? firstChange(version) : undefined);
    const first = next === "terms" ? main.find((item) => item.key === MAIN[0]) ?? main[0] ?? terms[0] : duties[0] && dutyItem(duties[0]);
    setSelected(first?.rowId);
  }

  const facts = full || !short ? proven : main;
  /** Every fact on screen has its sentence softly marked. Only the picked one gets the string. */
  const shown = (comparing ? changes : [...answer, ...review, ...(tab === "terms" ? facts : items)]).filter((item, index, all) => item.page && all.findIndex((other) => other.rowId === item.rowId) === index);

  const group = (title: string, rows: Item[]) =>
    !!rows.length && (
      <>
        {title && <h3>{title}</h3>}
        <ul>
          {rows.map((item) => (
            <Row
              key={item.rowId} item={item} open={item.rowId === term?.rowId}
              onOpen={() => setSelected(item.rowId)} onNear={(on) => setNear(on ? item.rowId : undefined)}
            />
          ))}
        </ul>
      </>
    );

  return (
    <article className="viewer">
      <header>
        <div>
          <h2>{contract.role === "vendor" ? `What ${contract.counterparty} promises you` : `What you promise ${contract.counterparty}`}</h2>
          {!contract.read_by && <p className="muted">AI is looking for the promises in this contract.</p>}
          {detail?.gist && (
            <p className="gist">
              {detail.gist.text}
              {gist.map((item) => <button key={item.rowId} aria-pressed={item.rowId === selected && !comparing} onClick={() => { if (tab === "changes") setTab("terms"); setSelected(item.rowId); }}>{item.label}</button>)}
            </p>
          )}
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
          {!contract.read_by && failed && <p className="muted">This contract could not be read. Choose “Read with AI” to try again.</p>}
          {!contract.read_by && !failed && <ul className="finding" aria-label="Reading">{MAIN.map((key, index) => <li key={key} style={{ animationDelay: `${index * 0.15}s` }} />)}</ul>}
          {!!detail?.read_by && (
            <div className="tabs">
              <button aria-pressed={tab === "terms"} onClick={() => open("terms")}>Key facts</button>
              <button aria-pressed={tab === "duties"} onClick={() => open("duties")}>
                Who does what
              </button>
              <button aria-pressed={tab === "changes"} onClick={() => open("changes")}>
                What changed{!!version?.changes.length && <b>{version.changes.length}</b>}
              </button>
            </div>
          )}
          {group("From your question", answer)}
          {tab === "changes" && !version && <NewVersion contract={contract} busy={busy} onAdd={addVersion} />}
          {comparing && (
            <Changes
              contract={contract} version={version} selected={term?.rowId} busy={busy}
              labelOf={(change) => (change.term && PLAIN[change.term]?.[contract.role]) || change.title}
              onPick={setSelected} onNear={setNear} onAccept={accept} onDrop={drop}
            />
          )}
          {group("Check these yourself", review)}
          {tab === "terms" && group("", facts)}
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
        <Pages
          pages={comparing ? version.pages : detail?.pages} kind={comparing ? version.kind : contract.kind} name={contract.counterparty}
          urlOf={(page) => (comparing ? api.versionUrl(contract.id, page, version.file) : api.pageUrl(contract.id, page, contract.file))} term={term} items={shown} near={near} scanning={(!contract.read_by && !failed) || (tab === "changes" && !version && busy)} onPick={setSelected} drawn={drawn} onDrawn={(page) => setDrawn((pages) => [...pages, page])} />
        <Thread container={body} term={shown.find((item) => item.rowId === term?.rowId)} />
      </div>
    </article>
  );
}

function Row({ item, open, onOpen, onNear }: { item: Item; open: boolean; onOpen: () => void; onNear: (on: boolean) => void }) {
  return (
    <li className={open ? "term open" : "term"} data-row={item.rowId} onPointerEnter={() => onNear(true)} onPointerLeave={() => onNear(false)}>
      <button onClick={onOpen} aria-expanded={open}>
        {item.value && <strong className={item.value.length > 14 ? "long" : undefined}>{item.value}</strong>}
        <span className={item.value ? undefined : "sentence"}>{item.label}</span>
      </button>
      {open && (
        <div className={item.review_reason ? "proof" : "proof small-only"}>
          <blockquote>{item.quote}</blockquote>
          {item.review_reason && <p className="reason">{item.review_reason} <a href="#/review">Decide in To check</a></p>}
          {item.page && (
            <button className="jump" onClick={() => document.querySelector(".mark")?.scrollIntoView({ block: "center" })}>
              Show in contract
            </button>
          )}
        </div>
      )}
    </li>
  );
}

const leftmost = (item: Item) => item.boxes.reduce((best, box, index) => (box[0] < item.boxes[best]![0] - 0.01 ? index : best), 0);

/** What nobody asked for is opened first. */
const firstChange = (version: Version) => {
  const first = version.changes.find((change) => change.better === false && !change.asked) ?? version.changes.find((change) => !change.asked) ?? version.changes[0];
  return first && rowOf(first);
};

interface PagesProps {
  pages?: { number: number; text: string }[];
  kind: Contract["kind"];
  name: string;
  urlOf: (page: number) => string;
  term?: Item;
  items: Item[];
  near?: string;
  scanning: boolean;
  onPick: (rowId: string) => void;
  drawn: string[];
  onDrawn: (page: string) => void;
}

function Pages({ pages, kind, name, urlOf, term, items, near, scanning, onPick, drawn, onDrawn }: PagesProps) {
  const scroller = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const box = scroller.current;
    const mark = box?.querySelector(".mark");
    if (!box || !mark) return;
    const top = mark.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop;
    const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    box.scrollTo({ top: top - box.clientHeight / 3, behavior: calm ? "auto" : "smooth" });
  }, [term?.rowId, pages, drawn.length]);

  return (
    <div
      className={scanning ? "sheets scanning" : "sheets"}
      ref={scroller}
      tabIndex={0}
      role="region"
      aria-label={`${name} contract text`}
    >
      {pages?.map((page) => {
        const here = term?.page === page.number ? term : undefined;
        if (kind === "pdf") {
          const url = urlOf(page.number);
          const ready = drawn.includes(url);
          return (
            <figure className={ready ? "sheet" : "sheet waiting"} key={page.number}>
              {/* The page is a picture, so screen readers get the extracted text below. */}
              <img
                src={url} alt="" width="1400" height="1980" onLoad={() => onDrawn(url)}
                onError={({ currentTarget: image }) => setTimeout(() => { image.src = `${url}&again=${Date.now()}`; }, 3000)}
              />
              {/* The proof of every fact on screen. Each can also be picked from its row, so this is for the mouse. */}
              {/* A string is tied to the line that starts furthest left, so it does not run over the text. */}
              {ready && [...items.filter((item) => item !== term && item.rowId !== here?.rowId), ...(here ? [here] : [])].filter((item) => item.page === page.number).map((item) =>
                item.boxes.map(([left, top, width, height], index) => (
                  <span
                    className={item.rowId === here?.rowId ? "mark" : item.rowId === near ? "hint near" : "hint"}
                    data-proof={index === leftmost(item) ? item.rowId : undefined}
                    key={`${item.rowId}-${index}-${item.rowId === here?.rowId}`}
                    onClick={() => onPick(item.rowId)}
                    style={{
                      left: `${left * 100}%`,
                      top: `${top * 100}%`,
                      width: `${width * 100}%`,
                      height: `${height * 100}%`,
                      animationDelay: `${index * 120}ms`,
                    }}
                  />
                )),
              )}
              <figcaption className="sr-only">Page {page.number}. {page.text}</figcaption>
            </figure>
          );
        }
        const start = here?.start ?? 0;
        const end = here?.end ?? 0;
        return (
          <div className="sheet text" key={page.number}>
            {page.text.slice(0, start)}
            {here && <mark className="mark" data-proof={here.rowId}>{page.text.slice(start, end)}</mark>}
            {page.text.slice(end)}
          </div>
        );
      })}
    </div>
  );
}

/** The red thread: it ties the picked fact to the sentence that proves it. */
function Thread({ container, term }: { container: React.RefObject<HTMLDivElement | null>; term?: Item }) {
  const svg = useRef<SVGSVGElement>(null);

  useLayoutEffect(() => {
    const box = container.current;
    const pages = box?.querySelector<HTMLElement>(".sheets");
    const list = box?.querySelector<HTMLElement>(".terms");
    if (!box || !pages || !list) return;

    function draw() {
      const line = svg.current?.firstElementChild;
      if (!line || !term) return;
      const row = box!.querySelector<HTMLElement>(`[data-row="${term.rowId}"] > button`);
      const mark = box!.querySelector<HTMLElement>(`[data-proof="${term.rowId}"]`);
      line.toggleAttribute("hidden", !row || !mark);
      if (!row || !mark) return;
      const origin = box!.getBoundingClientRect();
      const from = row.getBoundingClientRect();
      const to = mark.getBoundingClientRect();
      // When an end is scrolled out of view, the string runs to the edge it left by.
      const clamp = (end: DOMRect, area: DOMRect) =>
        Math.min(Math.max(end.top + end.height / 2, area.top + 8), area.bottom - 8) - origin.top;
      const x1 = from.right - origin.left;
      const y1 = clamp(from, list!.getBoundingClientRect());
      const x2 = to.left - origin.left - 4;
      const y2 = clamp(to, pages!.getBoundingClientRect());
      const bend = (x2 - x1) / 2;
      line.children[0]!.setAttribute("d", `M${x1} ${y1} C${x1 + bend} ${y1} ${x2 - bend} ${y2} ${x2} ${y2}`);
      line.children[1]!.setAttribute("transform", `translate(${x1} ${y1})`);
      line.children[2]!.setAttribute("transform", `translate(${x2} ${y2})`);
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
    <svg className="thread" aria-hidden="true" ref={svg}>
      {term && (
        <g key={term.rowId}>
          <path pathLength={1} />
          <circle r="4.5" />
          <circle r="4.5" />
        </g>
      )}
    </svg>
  );
}
