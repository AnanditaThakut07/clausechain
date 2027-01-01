import { useEffect, useRef, useState } from "react";
import { api, type Answer, type Contract, type Proof } from "./api";

/** The sentence an answer points to, kept while its contract opens. */
let pointed: { document_id: string; proof: Proof } | undefined;
export const pointedAt = (id: string) => (pointed?.document_id === id ? pointed.proof : undefined);

/** Questions that fit the contracts in this browser. */
function examples(contracts: Contract[]): string[] {
  const read = contracts.filter((item) => item.read_by);
  const vendor = read.find((item) => item.role === "vendor")?.counterparty;
  const customer = read.find((item) => item.role === "customer")?.counterparty;
  return [
    vendor && `Can I leave ${vendor} early?`,
    customer && `How fast must I tell ${customer} about a data breach?`,
    "Which contract renews next?",
    customer && `What do I owe ${customer} if I am down?`,
  ].filter((text): text is string => !!text);
}

export function Ask({ open, onClose }: { open: boolean; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [contracts, setContracts] = useState<Contract[]>([]);
  const [text, setText] = useState("");
  const [asked, setAsked] = useState("");
  const [answer, setAnswer] = useState<Answer>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) { dialog.current?.close(); return; }
    dialog.current?.showModal();
    api.list().then(setContracts, () => undefined);
  }, [open]);

  async function ask(question: string) {
    if (busy || question.trim().length < 3) return;
    setText("");
    setAsked(question.trim());
    setAnswer(undefined);
    setError("");
    setBusy(true);
    try {
      setAnswer(await api.ask(question.trim()));
    } catch (reason) {
      setError((reason as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const read = contracts.filter((item) => item.read_by).length;
  const more = examples(contracts).filter((question) => question !== asked);

  return (
    <dialog ref={dialog} className="asker" aria-labelledby="ask-title" onClose={onClose} onClick={(event) => event.target === dialog.current && onClose()}>
      <div className="ask-body">
        <header>
          <h2 id="ask-title">Ask your contracts</h2>
          <button className="plain-x" aria-label="Close" onClick={onClose}>✕</button>
        </header>
        <form onSubmit={(event) => { event.preventDefault(); void ask(text); }}>
          <input
            aria-label="Your question" placeholder={asked ? "Ask something else" : "Type a question in your own words"} autoFocus
            maxLength={300} value={text} onChange={(event) => setText(event.target.value)}
          />
          <button className="primary" disabled={busy || text.trim().length < 3}>Ask</button>
        </form>

        {asked && (
          <section className="reply" aria-live="polite">
            <p className="asked-text">{asked}</p>
            {busy && <p className="looking">Looking through {read === 1 ? "1 contract" : `${read} contracts`}</p>}
            {error && <p className="error" role="alert">{error}</p>}
            {answer && (
              <>
                <p className={`answer ${answer.status}`}>{answer.answer}</p>
                {answer.status === "advice" && <a className="button" href="#/sign" onClick={onClose}>See which promises clash</a>}
                {!!answer.sources.length && (
                  <ol className="slips">
                    {answer.sources.map((source, index) => (
                      <li key={`${source.document_id} ${source.start}`} style={{ animationDelay: `${0.25 + index * 0.18}s` }}>
                        <a
                          href={`#/contracts/${source.document_id}/${source.row ?? `answer-${source.page}-${source.start}`}`}
                          onClick={() => { pointed = { document_id: source.document_id, proof: source }; onClose(); }}
                        >
                          <b>{source.company}<small>{source.label}</small></b>
                          <q>{source.quote.replace(/^\d+(\.\d+)*\s+/, "")}</q>
                          <span>Open in contract</span>
                        </a>
                      </li>
                    ))}
                  </ol>
                )}
                {answer.status === "proven" && <p className="verified">Numbers and dates checked against the contract</p>}
                {!!answer.not_searched.length && <p className="muted">Not searched, because there was too much text: {answer.not_searched.join(", ")}.</p>}
              </>
            )}
          </section>
        )}

        {!busy && !!read && (
          <div className="tries">
            {more.slice(0, asked ? 3 : 4).map((question) => <button key={question} onClick={() => void ask(question)}>{question}</button>)}
          </div>
        )}
        {!busy && !read && <p className="muted">There is nothing to ask yet. <a href="#/contracts/samples" onClick={onClose}>Load the sample contracts</a></p>}
      </div>
    </dialog>
  );
}
