import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { api, type Contract, type ContractDetail, type Term } from "./api";

const READERS = { gemini: "Read by Gemini", groq: "Read by Groq", basic: "Basic reading, without AI" };

interface Props {
  contract: Contract;
  failed: boolean;
  onRead: () => Promise<ContractDetail>;
  onDelete: () => void;
}

export function Viewer({ contract, failed, onRead, onDelete }: Props) {
  const [detail, setDetail] = useState<ContractDetail>();
  const [selected, setSelected] = useState<number>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const body = useRef<HTMLDivElement>(null);

  function show(next: ContractDetail) {
    setDetail(next);
    setSelected(next.terms.find((term) => !term.review_reason)?.id);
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

  const term = detail?.terms.find((item) => item.id === selected);
  const proven = detail?.terms.filter((item) => !item.review_reason) ?? [];
  const review = detail?.terms.filter((item) => item.review_reason) ?? [];
  const row = (item: Term) => (
    <TermRow key={item.id} term={item} open={item.id === selected} onOpen={() => setSelected(item.id)} />
  );

  return (
    <article className="viewer">
      <header>
        <div>
          <h2>{contract.counterparty}</h2>
          <p className="muted">
            {contract.filename}
            {contract.read_by && <>. {READERS[contract.read_by]}.</>}
          </p>
        </div>
        <div className="actions">
          {(contract.read_by === "basic" || failed) && (
            <button onClick={readAgain} disabled={busy}>{busy ? "Reading…" : "Read with AI"}</button>
          )}
          <button onClick={onDelete}>Delete</button>
        </div>
      </header>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="reader" ref={body}>
        <section className="terms" aria-label="Key terms">
          {!contract.read_by && (
            <p className="muted">
              {failed ? "This contract could not be read. Choose “Read with AI” to try again." : "Finding the key terms…"}
            </p>
          )}
          {!!review.length && (
            <>
              <h3>Check these yourself</h3>
              <ul>{review.map(row)}</ul>
            </>
          )}
          {!!proven.length && (
            <>
              <h3>Backed by the contract’s own words</h3>
              <ul>{proven.map(row)}</ul>
            </>
          )}
          {!!detail?.not_found.length && (
            <>
              <h3>Not found in this contract</h3>
              <p className="muted">{detail.not_found.join(", ")}</p>
            </>
          )}
        </section>
        <Pages detail={detail} contract={contract} term={term} />
        <Thread container={body} term={term} />
      </div>
    </article>
  );
}

function TermRow({ term, open, onOpen }: { term: Term; open: boolean; onOpen: () => void }) {
  return (
    <li className={open ? "term open" : "term"} data-term={term.id}>
      <button onClick={onOpen} aria-expanded={open}>
        <span>{term.label}</span>
        <strong>{term.value}</strong>
      </button>
      {open && (
        <div className="proof">
          <blockquote>{term.quote}</blockquote>
          {term.review_reason ? (
            <p className="reason">{term.review_reason}</p>
          ) : (
            <p className="muted">Exact words found on page {term.page}</p>
          )}
          {term.page && (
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

function Pages({ detail, contract, term }: { detail?: ContractDetail; contract: Contract; term?: Term }) {
  const scroller = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const box = scroller.current;
    const mark = box?.querySelector(".mark");
    if (!box || !mark) return;
    const top = mark.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop;
    const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    box.scrollTo({ top: top - box.clientHeight / 3, behavior: calm ? "auto" : "smooth" });
  }, [term, detail]);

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
                  key={`${here.id}-${index}`}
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
function Thread({ container, term }: { container: React.RefObject<HTMLDivElement | null>; term?: Term }) {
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
      <path key={term?.id} ref={line} pathLength={1} />
      <g ref={ends}><circle r="5" /><circle r="5" /></g>
    </svg>
  );
}
