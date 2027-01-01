import { useMemo, useState } from "react";
import type { Finding, Fix, FixState, Letter, Role } from "./api";

export interface FixActions {
  busy: boolean;
  write: (one?: { check: string; vendor_id: string; side: Role }) => void;
  change: (fix: Fix, change: { clause?: string; state?: FixState }) => Promise<boolean>;
  sent: (letter: Letter) => Promise<boolean>;
}

/** The fix for one gap, from the first draft to the other company saying yes. */
export function FixBox({ finding, fix, actions }: { finding: Finding; fix?: Fix; actions: FixActions }) {
  const [text, setText] = useState<string>();
  const one = (side: Role) => actions.write({ check: finding.check, vendor_id: finding.theirs.document_id, side });

  if (!fix) {
    return (
      <div className="fix">
        <p><b>AI can write the wording that closes this gap</b></p>
        <button className="primary" disabled={actions.busy} onClick={() => actions.write()}>
          {actions.busy ? "Writing and checking…" : "Write the fixes for me"}
        </button>
      </div>
    );
  }
  if (fix.state === "agreed") {
    return (
      <div className="fix">
        <p><b>{fix.company} agreed to {fix.new_value}</b>Make sure the contract you sign has this wording.</p>
        <blockquote>{fix.clause}</blockquote>
        <div className="actions"><button disabled={actions.busy} onClick={() => actions.change(fix, { state: "sent" })}>Undo</button></div>
      </div>
    );
  }
  const draft = fix.state === "draft";
  return (
    <div className="fix" key={fix.id}>
      <div className="fix-head">
        <p><b>Ask {fix.company} for {fix.new_value}</b></p>
        {draft && text === undefined && (
          <div className="tabs" role="group" aria-label="Who to ask">
            {(["customer", "vendor"] as const).map((side) => (
              <button key={side} aria-pressed={fix.side === side} disabled={actions.busy} onClick={() => fix.side !== side && one(side)}>
                Ask {side === "customer" ? finding.yours.company : finding.theirs.company}
              </button>
            ))}
          </div>
        )}
      </div>
      {text === undefined ? <Redline key={fix.clause} before={fix.old_quote} after={fix.clause} /> : (
        <textarea aria-label="New wording" value={text} rows={4} onChange={(event) => setText(event.target.value)} />
      )}
      {text === undefined && draft && (
        <details className="how checked">
          <summary>{{ ai: "Written by AI", template: "Standard wording", person: "Edited by you" }[fix.written_by]}<span>{fix.proof.length} checks passed</span></summary>
          {fix.why && <p>{fix.why}</p>}
          <ul className="proof-list" aria-label="Checked by code">
            {fix.proof.map((item) => <li key={item}>{item}</li>)}
          </ul>
          {fix.written_by === "ai" && fix.tries > 1 && <p>The AI’s first try failed these checks, so it wrote this one again.</p>}
          {fix.written_by === "template" && <p>The AI could not be reached or did not pass the checks.</p>}
        </details>
      )}
      <div className="actions">
        {draft && text === undefined && (
          <>
            <button className="primary" disabled={actions.busy} onClick={() => actions.change(fix, { state: "approved" })}>Use this wording</button>
            <button disabled={actions.busy} onClick={() => setText(fix.clause)}>Edit</button>
          </>
        )}
        {text !== undefined && (
          <>
            <button className="primary" disabled={actions.busy} onClick={async () => { if (await actions.change(fix, { clause: text })) setText(undefined); }}>Save</button>
            <button onClick={() => setText(undefined)}>Cancel</button>
          </>
        )}
        {fix.state === "approved" && (
          <>
            <a className="button" href="#letters" onClick={(event) => { event.preventDefault(); document.getElementById("letters")?.scrollIntoView({ behavior: "smooth", block: "start" }); }}>See it in the email</a>
            <button disabled={actions.busy} onClick={() => actions.change(fix, { state: "draft" })}>Change it</button>
          </>
        )}
        {fix.state === "sent" && (
          <>
            <a className="button primary" href={`#/contracts/${fix.side === "customer" ? finding.yours.document_id : finding.theirs.document_id}/changes`}>Compare their reply</a>
            <button disabled={actions.busy} onClick={() => actions.change(fix, { state: "agreed" })}>They agreed</button>
            <button disabled={actions.busy} onClick={() => actions.change(fix, { state: "draft" })}>They said no</button>
          </>
        )}
      </div>
    </div>
  );
}

/** The old clause with the changes marked on it, the way lawyers mark up a contract. */
export function Redline({ before, after }: { before: string; after: string }) {
  const parts = useMemo(() => compareWords(before, after), [before, after]);
  return (
    <p className="redline">
      {parts.map((part, index) =>
        part.kind === "same" ? <span key={index}>{part.text}</span>
          : part.kind === "old" ? <del key={index}>{part.text}</del>
            : <ins key={index}>{part.text}</ins>,
      )}
    </p>
  );
}

type Part = { kind: "same" | "old" | "new"; text: string };

/** Longest common run of words. Clauses are short, so the simple table is fast enough. */
function compareWords(before: string, after: string): Part[] {
  const a = before.split(/(?<=\s)/);
  const b = after.split(/(?<=\s)/);
  const same = (i: number, j: number) => a[i]!.trim() === b[j]!.trim();
  const length = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      length[i]![j] = same(i, j) ? length[i + 1]![j + 1]! + 1 : Math.max(length[i + 1]![j]!, length[i]![j + 1]!);
    }
  }
  const parts: Part[] = [];
  const add = (kind: Part["kind"], text: string) => {
    const last = parts[parts.length - 1];
    if (last?.kind === kind) last.text += text;
    else parts.push({ kind, text });
  };
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && same(i, j)) {
      add("same", b[j]!);
      i++;
      j++;
    } else if (i < a.length && (j === b.length || length[i + 1]![j]! >= length[i]![j + 1]!)) add("old", a[i++]!);
    else add("new", b[j++]!);
  }
  return parts;
}

/** One email for each company, built from the wording the user approved. */
export function Letters({ letters, actions }: { letters: Letter[]; actions: FixActions }) {
  if (!letters.length) return null;
  return (
    <section className="letters" id="letters">
      <h2>{letters.length === 1 ? "Your email is ready" : "Your emails are ready"}</h2>
      <p className="muted">ClauseChain never sends anything. Read it, change it, and send it yourself.</p>
      {letters.map((letter) => <LetterCard key={`${letter.document_id} ${letter.body}`} letter={letter} actions={actions} />)}
    </section>
  );
}

function LetterCard({ letter, actions }: { letter: Letter; actions: FixActions }) {
  const [body, setBody] = useState(letter.body);
  const [copied, setCopied] = useState("");
  const mail = `mailto:?subject=${encodeURIComponent(letter.subject)}&body=${encodeURIComponent(body)}`;

  async function copy() {
    try {
      await navigator.clipboard.writeText(`Subject: ${letter.subject}\n\n${body}`);
      setCopied("Copied");
    } catch {
      setCopied("Select the text and copy it");
    }
    setTimeout(() => setCopied(""), 2500);
  }

  return (
    <article className="letter">
      <header>
        <p><span>To</span>{letter.company}</p>
        <p><span>Subject</span>{letter.subject}</p>
      </header>
      <textarea aria-label={`Email to ${letter.company}`} value={body} rows={18} onChange={(event) => setBody(event.target.value)} />
      <div className="actions">
        <button className="primary" onClick={copy}>{copied || "Copy email"}</button>
        {/* Mail apps cut off very long links, so only short emails get this button. */}
        {mail.length < 1900 && <a className="button" href={mail}>Open in my email app</a>}
        <button disabled={actions.busy} onClick={() => actions.sent(letter)}>I sent it</button>
      </div>
    </article>
  );
}
