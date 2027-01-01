import { Fragment, useEffect, useRef, useState, type FormEvent } from "react";
import { api, type Contract, type Role } from "./api";
import { Viewer } from "./Viewer";

const GROUPS: { role: Role; title: string; note: string; empty: string }[] = [
  { role: "vendor", title: "Your vendors", note: "promise you", empty: "No vendor contracts yet." },
  { role: "customer", title: "Your customers", note: "are promised by you", empty: "No customer contracts yet." },
];

export function Contracts({ openId, openTerm }: { openId?: string; openTerm?: string }) {
  const [contracts, setContracts] = useState<Contract[]>();
  const [selected, setSelected] = useState<string>();
  const [error, setError] = useState("");
  const [failed, setFailed] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    let left = false;
    api.list().then(
      (items) => {
        if (left) return;
        setContracts(items);
        setSelected(items.find((item) => item.id === openId)?.id ?? items[0]?.id);
        // The front page links here to start with the samples.
        if (openId === "samples") {
          history.replaceState(null, "", "#/contracts");
          if (!items.length) void loadSamples();
        }
      },
      (reason: Error) => setError(reason.message),
    );
    return () => { left = true; };
  }, []);

  // An answer or an alert can point to another contract while this page is open.
  useEffect(() => {
    if (openId && contracts?.some((item) => item.id === openId)) setSelected(openId);
  }, [openId, openTerm]);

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
    } catch (reason) {
      setError((reason as Error).message);
    }
  }

  // First pages are fetched ahead, one by one, so a contract is there as soon as it is opened.
  const files = contracts?.filter((item) => item.kind === "pdf").map((item) => api.pageUrl(item.id, 1, item.file)).join(" ");
  useEffect(() => {
    let left = false;
    void (async () => {
      for (const url of files?.split(" ") ?? []) {
        if (left || !url) return;
        const page = new Image();
        page.src = url;
        await page.decode().catch(() => undefined);
      }
    })();
    return () => { left = true; };
  }, [files]);

  // Contracts are read one at a time, so a free AI plan's rate limit is not hit at once.
  const waiting = contracts?.filter((item) => !item.read_by && !failed.includes(item.id));
  // The one being read is finished first. After it comes the one on screen.
  const current = useRef<string>(undefined);
  const reading = (waiting?.find((item) => item.id === current.current) ?? waiting?.find((item) => item.id === selected) ?? waiting?.[0])?.id;
  useEffect(() => { current.current = reading; }, [reading]);
  useEffect(() => {
    if (!reading) return;
    api.readTerms(reading).then(update, () => setFailed((ids) => [...ids, reading]));
  }, [reading]);

  function update(changed: Contract) {
    setContracts((items) => items?.map((item) => (item.id === changed.id ? changed : item)));
  }

  const active = contracts?.find((item) => item.id === selected);

  return (
    <section className="page">
      {error && <p className="error" role="alert">{error}</p>}
      {!contracts && !error && <>
          <p className="muted">Loading your contracts…</p>
          <p className="muted late">The free server sleeps when nobody uses it. Waking it can take a minute.</p>
        </>}

      {contracts?.length === 0 && (
        <div className="start">
          <h1>Add both sides of a promise</h1>
          <p>
            Start with one vendor contract and the customer contract that depends on it. ClauseChain reads both
            and shows where you promise more than you were promised.
          </p>
          <div className="actions">
          <button className="primary" onClick={loadSamples} disabled={busy}>
            {busy ? "Loading samples…" : "Try 5 sample contracts"}
          </button>
          <button onClick={() => dialog.current?.showModal()}>Add contract</button>
          </div>
        </div>
      )}

      {!!contracts?.length && (
        <div className="desk">
          <div className="chain">
            {GROUPS.map((group) => {
              const items = contracts.filter((item) => item.role === group.role);
              return (
                <Fragment key={group.role}>
                {group.role === "customer" && <div className="you"><b>You</b></div>}
                <div className={`group ${group.role}`}>
                  <h2>{group.title} <small>{group.note}</small></h2>
                  {!items.length && <p className="muted">{group.empty}</p>}
                  <ul>
                    {items.map((item) => (
                      <li key={item.id} className={item.id === reading ? "reading" : item.read_by ? "read" : undefined}>
                        <button
                          className="contract"
                          aria-pressed={item.id === selected}
                          onClick={() => setSelected(item.id)}
                        >
                          <strong>{item.counterparty}</strong>
                          {status(item, reading, failed) && <span>{status(item, reading, failed)}</span>}
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
                </Fragment>
              );
            })}
            <button className="add" onClick={() => dialog.current?.showModal()}>Add contract</button>
          </div>
          {active && <Viewer
              key={`${active.id} ${active.read_by} ${active.file} ${active.id === openId ? openTerm : ""}`}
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
              onReplaced={update}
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

function status(item: Contract, reading: string | undefined, failed: string[]) {
  if (item.id === reading) return "Reading…";
  if (failed.includes(item.id)) return "Not read";
  return item.read_by ? "" : "Waiting";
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
