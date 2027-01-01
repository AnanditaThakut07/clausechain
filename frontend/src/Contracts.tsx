import { useEffect, useRef, useState, type FormEvent } from "react";
import { api, type Contract, type Role } from "./api";
import { Viewer } from "./Viewer";
import { Wire } from "./Wire";

const GROUPS: { role: Role; title: string; empty: string }[] = [
  { role: "vendor", title: "Vendors promise you", empty: "No vendor contracts yet." },
  { role: "customer", title: "You promise customers", empty: "No customer contracts yet." },
];

export function Contracts({ openId, openTerm }: { openId?: string; openTerm?: string }) {
  const [contracts, setContracts] = useState<Contract[]>();
  const [selected, setSelected] = useState<string>();
  const [error, setError] = useState("");
  const [failed, setFailed] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    api.list().then(
      (items) => {
        setContracts(items);
        setSelected(items.find((item) => item.id === openId)?.id ?? items[0]?.id);
      },
      (reason: Error) => setError(reason.message),
    );
  }, []);

  async function loadSamples() {
    setBusy(true);
    setError("");
    try {
      const items = await api.samples();
      setContracts(items);
      setSelected(items[0]?.id);
    } catch (reason) {
      setError((reason as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function remove(contract: Contract) {
    if (!confirm(`Delete the ${contract.counterparty} contract? This cannot be undone.`)) return;
    setError("");
    try {
      await api.remove(contract.id);
      const rest = (contracts ?? []).filter((item) => item.id !== contract.id);
      setContracts(rest);
      setSelected(rest[0]?.id);
      dispatchEvent(new Event("clausechain:changed"));
    } catch (reason) {
      setError((reason as Error).message);
    }
  }

  // Contracts are read one at a time, so a free AI plan's rate limit is not hit at once.
  const reading = contracts?.find((item) => !item.read_by && !failed.includes(item.id))?.id;
  useEffect(() => {
    if (!reading) return;
    api.readTerms(reading).then(update, () => setFailed((ids) => [...ids, reading]));
  }, [reading]);

  function update(changed: Contract) {
    dispatchEvent(new Event("clausechain:changed"));
    setContracts((items) => items?.map((item) => (item.id === changed.id ? changed : item)));
  }

  const active = contracts?.find((item) => item.id === selected);

  return (
    <section className="page">
      <div className="page-head">
        <h1>Contracts</h1>
        {!!contracts?.length && (
          <button className="primary" onClick={() => dialog.current?.showModal()}>Add contract</button>
        )}
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      {!contracts && !error && <>
          <p className="muted">Loading your contracts…</p>
          <p className="muted late">The free server sleeps when nobody uses it. Waking it can take a minute.</p>
        </>}

      {contracts?.length === 0 && (
        <div className="empty">
          <div>
            <h2>Before you promise it, <em>check you can keep it.</em></h2>
            <p>
              Add what your vendors promise you, then what you promise your customers. ClauseChain finds
              the key terms on both sides and shows you the exact words behind each one.
            </p>
            <div className="actions">
              <button className="primary" onClick={() => dialog.current?.showModal()}>Add contract</button>
              <button onClick={loadSamples} disabled={busy}>
                {busy ? "Loading samples…" : "Try 5 sample contracts"}
              </button>
            </div>
          </div>
          <Demo />
        </div>
      )}

      {!!contracts?.length && (
        <div className="desk">
          <div className="chain">
            {GROUPS.map((group) => {
              const items = contracts.filter((item) => item.role === group.role);
              return (
                <div key={group.role} className={`group ${group.role}`}>
                  <h2>{group.title}</h2>
                  {!items.length && <p className="muted">{group.empty}</p>}
                  <ul>
                    {items.map((item) => (
                      <li key={item.id} className={item.id === reading ? "reading" : undefined}>
                        <button
                          className="contract"
                          aria-pressed={item.id === selected}
                          onClick={() => setSelected(item.id)}
                        >
                          <strong>{item.counterparty}</strong>
                          <span>{status(item, reading, failed)}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })}
          </div>
          {active && <Viewer
              key={`${active.id} ${active.read_by}`}
              contract={active}
              openTerm={active.id === openId ? openTerm : undefined}
              failed={failed.includes(active.id)}
              onRead={async () => {
                const detail = await api.readTerms(active.id);
                setFailed((ids) => ids.filter((id) => id !== active.id));
                update(detail);
                return detail;
              }}
              onDelete={() => remove(active)}
            />}
        </div>
      )}

      <AddContract
        dialog={dialog}
        onAdded={(contract) => {
          setContracts((items) => [...(items ?? []), contract]);
          setSelected(contract.id);
        }}
      />
    </section>
  );
}

/** A looping example of the problem. The same facts are in the text beside it. */
function Demo() {
  return (
    <div className="demo" aria-hidden="true">
      <div className="pair">
        <span><small>You promise</small><strong>99.9%</strong></span>
        <Wire broken joins />
        <span><small>Your vendor promises</small><strong>99.5%</strong></span>
      </div>
      <div className="lines">
        <p>Each contract looks fine on its own.</p>
        <p><b>₹1,00,000 owed</b> You pay your customer. Your vendor owes you nothing.</p>
        <p><b>Fixed before you sign</b> Promise 99.5%, or get 99.9% from your vendor.</p>
      </div>
    </div>
  );
}

function status(item: Contract, reading: string | undefined, failed: string[]) {
  if (item.id === reading) return "Reading…";
  if (failed.includes(item.id)) return "Not read";
  if (!item.read_by) return "Waiting";
  if (item.kind === "docx") return "Word file";
  return `${item.page_count} ${item.page_count === 1 ? "page" : "pages"}`;
}

function AddContract(props: {
  dialog: React.RefObject<HTMLDialogElement | null>;
  onAdded: (contract: Contract) => void;
}) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    setBusy(true);
    setError("");
    try {
      props.onAdded(
        await api.upload(data.get("file") as File, data.get("role") as Role, String(data.get("counterparty"))),
      );
      form.reset();
      props.dialog.current?.close();
    } catch (reason) {
      setError((reason as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <dialog ref={props.dialog} aria-labelledby="add-title">
      <form onSubmit={submit}>
        <h2 id="add-title">Add contract</h2>
        <fieldset>
          <legend>Who is this contract with?</legend>
          <label className="choice"><input type="radio" name="role" value="customer" defaultChecked /> A customer</label>
          <label className="choice"><input type="radio" name="role" value="vendor" /> A vendor</label>
        </fieldset>
        <label>
          Company name
          <input name="counterparty" required maxLength={120} autoComplete="off" />
        </label>
        <label>
          Contract file
          <input name="file" type="file" required accept=".pdf,.docx" />
          <small>PDF or Word, up to 10 MB. This is a public demo, so do not upload confidential contracts.</small>
        </label>
        {error && <p className="error" role="alert">{error}</p>}
        <div className="actions">
          <button className="primary" disabled={busy}>{busy ? "Adding…" : "Add contract"}</button>
          <button type="button" onClick={() => props.dialog.current?.close()}>Cancel</button>
        </div>
      </form>
    </dialog>
  );
}
