import { useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import type { Finding, Side, SignCheck } from "./api";

/** Every step from the contracts to the verdict. Picking one lights up its whole route. */

type Tone = "gap" | "holds" | "unknown" | "source";

interface Item {
  id: string;
  column: number;
  tone: Tone;
  title: string;
  note: string;
  side?: Side;
  finding?: Finding;
  /** Height in the graph, in rows. */
  row: number;
}

const COLUMNS = ["Contracts", "Their words", "Checks", "What it means", "Verdict"];
const WIDTHS = [0.15, 0.23, 0.17, 0.19, 0.13];
const PITCH = 54;
const TALL = 42;

const MEANS = { gap: "Not backed", holds: "Backed", unknown: "Not settled" };

function build(findings: Finding[], title: string) {
  const items = new Map<string, Item>();
  const links = new Map<string, { from: string; to: string; tone: Tone }>();
  const join = (from: string, to: string, tone: Tone) => links.set(`${from}>${to}`, { from, to, tone });
  const rows: Record<string, number[]> = {};
  let row = 0;

  findings.forEach((finding) => {
    const key = `${finding.theirs.document_id} ${finding.check}`;
    const own: number[] = [];
    for (const side of [finding.yours, finding.theirs]) {
      const word = `word ${side.document_id} ${side.term}`;
      if (!items.has(word)) {
        items.set(word, {
          id: word, column: 1, row, side, tone: side.quote ? "source" : "unknown",
          title: side.value ?? (side.quote ? "Unclear" : "Not found"),
          note: side.quote ? `“${side.quote}”` : `${finding.title} is not mentioned`,
        });
        own.push(row++);
      }
      const at = items.get(word)!.row;
      const contract = `contract ${side.document_id}`;
      if (!items.has(contract)) {
        items.set(contract, { id: contract, column: 0, row: 0, side, tone: "source", title: side.company, note: side === finding.yours ? "You promise" : "Promises you" });
      }
      (rows[contract] ??= []).push(at);
      join(contract, word, side.quote ? "source" : "unknown");
      join(word, `check ${key}`, finding.status);
    }
    const middle = own.reduce((sum, value) => sum + value, 0) / own.length;
    items.set(`check ${key}`, { id: `check ${key}`, column: 2, row: middle, finding, tone: finding.status, title: finding.title, note: MEANS[finding.status] });
    items.set(`result ${key}`, {
      id: `result ${key}`, column: 3, row: middle, finding, tone: finding.status,
      title: finding.amount ?? MEANS[finding.status], note: finding.amount_label ?? finding.impact,
    });
    join(`check ${key}`, `result ${key}`, finding.status);
    join(`result ${key}`, "verdict", finding.status);
  });
  for (const [id, used] of Object.entries(rows)) items.get(id)!.row = used.reduce((a, b) => a + b, 0) / used.length;
  const contracts = [...items.values()].filter((item) => item.column === 0).sort((a, b) => a.row - b.row);
  contracts.forEach((item, index) => { item.row = ((index + 0.5) / contracts.length) * row - 0.5; });
  const worst = findings.some((item) => item.status === "gap") ? "gap" : findings.some((item) => item.status === "unknown") ? "unknown" : "holds";
  items.set("verdict", { id: "verdict", column: 4, row: (row - 1) / 2, tone: worst, title, note: "" });
  return { items, links: [...links.values()], rows: row };
}

/** The front page shows a saved example, which has no contract to open. */
export function Evidence({ check, title, example }: { check: SignCheck; title: string; example?: boolean }) {
  const { items, links, rows } = useMemo(() => build(check.findings, title), [check.findings, title]);
  const [picked, setPicked] = useState<string>();
  const [hovered, setHovered] = useState<string>();
  const [width, setWidth] = useState(0);
  const box = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const watch = new ResizeObserver(([entry]) => setWidth(entry!.contentRect.width));
    watch.observe(box.current!);
    return () => watch.disconnect();
  }, []);

  const focus = hovered ?? picked;
  const route = useMemo(() => {
    if (!focus || !items.has(focus)) return;
    const found = new Set([focus]);
    const walk = (id: string, from: "from" | "to", to: "from" | "to") => {
      for (const link of links) {
        if (link[from] === id) {
          found.add(link[to]);
          walk(link[to], from, to);
        }
      }
    };
    walk(focus, "from", "to");
    // The verdict rests on everything, so walk back from the chosen step only.
    walk(focus, "to", "from");
    return found;
  }, [focus, items, links]);

  const space = (1 - WIDTHS.reduce((a, b) => a + b, 0)) / (WIDTHS.length - 1);
  const left = (column: number) => (WIDTHS.slice(0, column).reduce((a, b) => a + b, 0) + space * column) * width;
  const middle = (item: Item) => (item.row + 0.5) * PITCH;
  const chosen = picked ? items.get(picked) : undefined;

  return (
    <div className="evidence">
      <div className="graph-wrap">
        <div className="graph">
          <div className="columns" aria-hidden="true">
            {COLUMNS.map((name, column) => <span key={name} style={{ left: left(column) }}>{name}</span>)}
          </div>
          <div className="plot" ref={box} style={{ height: rows * PITCH }}>
            {!!width && (
              <>
                <svg width={width} height={rows * PITCH} aria-hidden="true">
                  {links.map((link) => {
                    const from = items.get(link.from)!;
                    const to = items.get(link.to)!;
                    const x1 = left(from.column) + WIDTHS[from.column]! * width;
                    const x2 = left(to.column);
                    const y1 = middle(from);
                    const y2 = middle(to);
                    const bend = (x2 - x1) * 0.55;
                    const d = `M${x1} ${y1}C${x1 + bend} ${y1} ${x2 - bend} ${y2} ${x2} ${y2}`;
                    const lit = route?.has(link.from) && route.has(link.to);
                    return (
                      <g key={`${link.from}>${link.to}`} className={`wire-${link.tone} ${lit ? "lit" : route ? "dim" : ""}`}>
                        <path d={d} pathLength={1} style={{ animationDelay: `${from.column * 0.35 + 0.15}s` }} />
                        {lit && <path className="flow" d={d} />}
                      </g>
                    );
                  })}
                </svg>
                {[...items.values()].map((item) => (
                  <button
                    key={item.id}
                    className={`dot ${item.tone} ${route?.has(item.id) ? "lit" : route ? "dim" : ""} ${item.id === "verdict" ? "final" : ""}`}
                    aria-pressed={item.id === picked}
                    style={{ left: left(item.column), width: WIDTHS[item.column]! * width, top: middle(item), minHeight: TALL, "--wait": `${item.column * 0.35}s` } as CSSProperties}
                    onClick={() => setPicked(item.id === picked ? undefined : item.id)}
                    onPointerEnter={(event) => event.pointerType === "mouse" && setHovered(item.id)}
                    onPointerLeave={() => setHovered(undefined)}
                  >
                    <strong>{item.title}</strong>
                    {item.note && <span>{item.note}</span>}
                  </button>
                ))}
              </>
            )}
          </div>
        </div>
      </div>
      <div className="trail" aria-live="polite">
        {chosen ? <Detail item={chosen} summary={check.summary} example={example} /> : <p className="muted">Pick any step to light up its route, from the words in a contract to the verdict.</p>}
      </div>
    </div>
  );
}

function Detail({ item, summary, example }: { item: Item; summary: string | null; example?: boolean }) {
  const { side, finding } = item;
  if (finding) {
    return (
      <>
        <div>
          <h3>{finding.title}</h3>
          <p>{finding.yours.company}: <b>{finding.yours.value ?? "not proven"}</b>. {finding.theirs.company}: <b>{finding.theirs.value ?? "not proven"}</b>.</p>
        </div>
        <div>
          <p>{finding.impact}</p>
          {finding.fix && <p><b>Fix:</b> {finding.fix}</p>}
        </div>
      </>
    );
  }
  if (side) {
    return (
      <>
        <div>
          <h3>{item.column ? item.title : side.company}</h3>
          <p>{item.column ? side.company : item.note}</p>
        </div>
        <div>
          {item.column > 0 && side.quote && <p className="quoted"><mark>{side.quote}</mark></p>}
          {!example && <a href={`#/contracts/${side.document_id}${item.column && side.quote ? `/${side.term}` : ""}`}>Open the contract{item.column > 0 && side.page ? ` at page ${side.page}` : ""}</a>}
        </div>
      </>
    );
  }
  return <><h3>{item.title}</h3><p>{summary}</p></>;
}
