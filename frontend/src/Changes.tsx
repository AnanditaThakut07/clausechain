import { useState } from "react";
import type { Contract, Version, VersionChange } from "./api";
import { Redline } from "./Fixes";

interface Props {
  contract: Contract;
  version: Version;
  labelOf: (change: VersionChange) => string;
  selected?: string;
  busy: boolean;
  onPick: (rowId: string) => void;
  onNear: (rowId?: string) => void;
  onAccept: () => void;
  onDrop: () => void;
}

export const rowOf = (change: VersionChange) => `change-${change.id}`;

/** What is different in the version they sent back. What you did not ask for comes first. */
export function Changes({ contract, version, labelOf, selected, busy, onPick, onNear, onAccept, onDrop }: Props) {
  const { changes, missing, gaps_before: before, gaps_after: after } = version;
  const knows = changes.some((change) => change.asked !== null) || !!missing.length;
  const quiet = changes.filter((change) => !change.asked);
  const agreed = changes.filter((change) => change.asked);

  const list = (title: string, tone: string, items: VersionChange[]) => !!items.length && (
    <>
      <h3 className={tone}>{title}</h3>
      <ul>
        {items.map((change) => {
          const open = rowOf(change) === selected;
          return (
            <li
              key={change.id} className={open ? "term change open" : "term change"} data-row={rowOf(change)}
              onPointerEnter={() => onNear(rowOf(change))} onPointerLeave={() => onNear()}
            >
              <button onClick={() => onPick(rowOf(change))} aria-expanded={open}>
                <span>{labelOf(change)}</span>
                {change.better !== null
                  ? <em className={change.better ? "good" : "bad"}>{change.better ? "Better for you" : "Worse for you"}</em>
                  : <em>{change.clause}</em>}
                {change.term
                  ? <strong><del>{change.before ?? "Not stated"}</del><i aria-label="changed to">→</i>{change.after ?? "Removed"}</strong>
                  : change.means && <p>{change.means}</p>}
              </button>
              {open && (
                <div className="proof">
                  {change.wanted && !change.asked && <p>You asked for <b>{change.wanted}</b>.</p>}
                  <Redline before={change.old_text ?? ""} after={change.new_text ?? ""} />
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </>
  );

  if (!changes.length) {
    return (
      <div className="newer">
        <p><b>The wording is the same.</b></p>
        <button disabled={busy} onClick={onDrop}>Close</button>
      </div>
    );
  }
  return (
    <div className="changes">
      {before !== null && after !== null && (
        <p className="gaps-move">
          <strong>{before}</strong><i aria-label="becomes">→</i><strong className={after < before ? "good" : after > before ? "bad" : undefined}>{after}</strong>
          <span>gaps, if you use this version</span>
        </p>
      )}
      {knows ? (
        <>
          {list("They changed this without being asked", "bad", quiet)}
          {!!missing.length && (
            <>
              <h3 className="bad">You asked, but nothing changed</h3>
              <ul className="missing">
                {missing.map((item) => <li key={item.title}><span>{item.title}</span><b>Still {item.still}</b><small>You asked for {item.wanted}</small></li>)}
              </ul>
            </>
          )}
          {list("You asked for this", "good", agreed)}
        </>
      ) : list(changes.length === 1 ? "1 change" : `${changes.length} changes`, "", changes)}
      {!!version.repeated && <p className="muted">The same new values also appear in {version.repeated === 1 ? "1 other sentence" : `${version.repeated} other sentences`}.</p>}
      <div className="actions decide">
        <button className="primary" disabled={busy} onClick={onAccept}>{busy ? "Saving…" : "Use this version"}</button>
        <button disabled={busy} onClick={onDrop}>Keep {contract.filename.length > 24 ? "the old one" : contract.filename}</button>
      </div>
    </div>
  );
}

/** Where the new file is added. */
export function NewVersion({ contract, busy, onAdd }: { contract: Contract; busy: boolean; onAdd: (file?: File) => void }) {
  const [over, setOver] = useState(false);
  if (busy) return <ul className="finding" aria-label="Comparing">{[0, 1, 2, 3].map((key) => <li key={key} style={{ animationDelay: `${key * 0.15}s` }} />)}</ul>;
  return (
    <div
      className={over ? "newer over" : "newer"}
      onDragOver={(event) => { event.preventDefault(); setOver(true); }}
      onDragLeave={() => setOver(false)}
      onDrop={(event) => { event.preventDefault(); setOver(false); const file = event.dataTransfer.files[0]; if (file) onAdd(file); }}
    >
      <svg viewBox="0 0 64 48" aria-hidden="true">
        <path d="M5 4h18l6 6v34H5z" /><path d="M35 4h18l6 6v34H35z" />
        <path className="old" d="M11 18h12M11 25h12M11 32h8" /><path className="old" d="M41 18h12M41 32h8" /><path className="new" d="M41 25h12" />
      </svg>
      <p><b>Did {contract.counterparty} send it back?</b>Find every change, even the ones they did not mention.</p>
      {contract.sample_version && <button className="primary" onClick={() => onAdd()}>Try a sample reply</button>}
      <label className={contract.sample_version ? "button" : "button primary"}>
        Choose the new file
        <input className="sr-only" type="file" accept=".pdf,.docx" onChange={(event) => { const file = event.target.files?.[0]; if (file) onAdd(file); }} />
      </label>
    </div>
  );
}
