import { useEffect, useRef, useState } from "react";
import { api, type ContractMap, type MapNode, type OutageStep, type Pair, type VendorOutage } from "./api";
import { markPlayed } from "./Guide";
import { Stage, type StageLink } from "./Stage";

const keyOf = (pair: Pair) => `${pair.customer_id} ${pair.vendor_id}`;

export function duration(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const rest = Math.round(minutes % 60);
  if (!hours) return `${rest} min`;
  return rest ? `${hours} h ${rest} min` : `${hours} h`;
}

/** The result for an outage of this length. The server has already worked out every step. */
export function stepAt(outage: VendorOutage, minutes: number): OutageStep | undefined {
  return outage.steps.filter((step) => step.after_minutes === 0 || minutes > step.after_minutes).pop();
}

export function Network() {
  const [map, setMap] = useState<ContractMap>();
  const [draft, setDraft] = useState<Pair[]>();
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [vendor, setVendor] = useState<string>();
  const [minutes, setMinutes] = useState(0);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    api.map().then(setMap, (reason: Error) => setError(reason.message));
  }, []);

  const outage = map?.outages.find((item) => item.vendor_id === vendor) ?? map?.outages[0];
  const step = outage && !draft ? stepAt(outage, minutes) : undefined;

  // Play the outage from the start: about seven seconds for the whole range.
  const position = useRef(0);
  useEffect(() => {
    if (!playing || !outage) return;
    let frame = 0;
    let last = performance.now();
    const tick = (now: number) => {
      position.current += ((now - last) / 7000) * outage.max_minutes;
      last = now;
      if (position.current >= outage.max_minutes) {
        setMinutes(outage.max_minutes);
        setPlaying(false);
        return;
      }
      setMinutes(Math.round(position.current));
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing, outage]);

  const broke = !!step?.broken.length;
  useEffect(() => { if (broke) markPlayed(); }, [broke]);

  function play() {
    if (playing) return setPlaying(false);
    position.current = outage && minutes < outage.max_minutes ? minutes : 0;
    setPlaying(true);
  }

  async function connect() {
    setBusy("suggest");
    setError("");
    try {
      const kept = (map?.links ?? []).map(({ customer_id, vendor_id }) => ({ customer_id, vendor_id }));
      const known = new Set(kept.map(keyOf));
      setDraft([...kept, ...(await api.suggestLinks()).filter((pair) => !known.has(keyOf(pair)))]);
    } catch (reason) {
      setError((reason as Error).message);
      setDraft(map?.links ?? []);
    } finally {
      setBusy("");
    }
  }

  async function save() {
    setBusy("save");
    setError("");
    try {
      setMap(await api.confirmLinks(draft ?? []));
      setDraft(undefined);
      setMinutes(0);
    } catch (reason) {
      setError((reason as Error).message);
    } finally {
      setBusy("");
    }
  }

  function toggle(pair: Pair) {
    setDraft((pairs = []) =>
      pairs.some((item) => keyOf(item) === keyOf(pair))
        ? pairs.filter((item) => keyOf(item) !== keyOf(pair))
        : [...pairs, pair],
    );
  }

  function pick(id: string) {
    if (!map || draft) return;
    if (map.nodes.find((node) => node.id === id)?.role === "customer") location.hash = `#/sign/${id}`;
    else if (map.outages.some((item) => item.vendor_id === id)) choose(id);
  }

  function choose(id: string) {
    setVendor(id);
    setPlaying(false);
    setMinutes(0);
  }

  const vendors = map?.nodes.filter((node) => node.role === "vendor") ?? [];
  const customers = map?.nodes.filter((node) => node.role === "customer") ?? [];
  const ready = !!vendors.length && !!customers.length;
  const unlinked = customers.some((node) => !map?.links.some((link) => link.customer_id === node.id));
  const unread = map?.nodes.some((node) => !node.read);

  const links: StageLink[] = draft
    ? draft.map((pair) => ({ id: keyOf(pair), vendor: pair.vendor_id, customer: pair.customer_id, state: "suggested" }))
    : (map?.links ?? []).map((link) => ({
        id: keyOf(link),
        vendor: link.vendor_id,
        customer: link.customer_id,
        state: link.gaps.length ? "strained" : link.unknown ? "plain" : "holds",
        broken: link.vendor_id === outage?.vendor_id && !!step?.broken.includes(link.customer_id),
      }));

  return (
    <section className="page">
      {error && <p className="error" role="alert">{error}</p>}
      {!map && !error && <p className="muted">Loading…</p>}
      {map && !ready && (
        <p className="muted">
          The map needs at least one vendor and one customer contract. <a href="#/contracts">Add contracts</a>
        </p>
      )}
      {map && ready && (
        <div className="network">
          {unlinked && !!map.links.length && !draft && (
            <p className="banner">
              Some customers are not connected yet.
              <button className="primary" onClick={connect} disabled={!!busy || unread}>{busy ? "Reading your contracts…" : "Connect my contracts"}</button>
            </p>
          )}
          <div className="stage-wrap">
            <Stage
              links={links}
              onPick={pick}
              nodes={[...vendors, ...customers].map((node) => ({
                id: node.id,
                side: node.role,
                tone: step && minutes > 0 && outage?.vendor_id === node.id ? "down" : step?.broken.includes(node.id) ? "hit" : undefined,
                label: node.role === "customer" ? `${node.name}. Open its check` : `${node.name}. Test an outage`,
                body: <NodeBody node={node} map={map} down={minutes > 0 && outage?.vendor_id === node.id && !draft} hit={!!step?.broken.includes(node.id)} />,
              }))}
            />
            {!map.links.length && !draft && (
              <div className="stage-cta">
                <h2>Which customers go down when a vendor does?</h2>
                <button className="primary" onClick={connect} disabled={!!busy || unread}>
                  {busy ? "Reading your contracts…" : unread ? "Contracts are still being read" : "Connect my contracts"}
                </button>
              </div>
            )}
          </div>
          {!!map.links.length && !draft && (
            <div className="legend">
              {links.some((link) => link.state === "holds") && <span className="holds">You can keep every promise</span>}
              {links.some((link) => link.state === "strained") && <span className="strained">You promised more than you get</span>}
              {links.some((link) => link.state === "plain") && <span className="plain">Not settled</span>}
              {links.some((link) => link.broken) && <span className="broken">Promise broken</span>}
              <button className="fold" onClick={() => setDraft(map.links.map(({ customer_id, vendor_id }) => ({ customer_id, vendor_id })))}>Change connections</button>
            </div>
          )}
          {draft && (
            <Connections vendors={vendors} customers={customers} draft={draft} busy={!!busy} onToggle={toggle} onSave={save} onCancel={() => setDraft(undefined)} />
          )}
          {outage && step && !draft && (
            <div className="outage">
              <div className="controls">
                {map.outages.length > 1 && (
                  <div className="picker">
                    {map.outages.map((item) => (
                      <button key={item.vendor_id} aria-pressed={item === outage} onClick={() => choose(item.vendor_id)}>
                        {vendors.find((node) => node.id === item.vendor_id)?.name}
                      </button>
                    ))}
                  </div>
                )}
                <label htmlFor="minutes">
                  If {vendors.find((node) => node.id === outage.vendor_id)?.name} is down this month for{" "}
                  <strong>{duration(minutes)}</strong>
                </label>
                <div className="slide">
                  <button className={unlinked ? undefined : "primary"} onClick={play}>{playing ? "Pause" : "Play the outage"}</button>
                  <div>
                    <input
                      id="minutes" type="range" min={0} max={outage.max_minutes} value={minutes}
                      aria-valuetext={duration(minutes)}
                      style={{ "--done": `${(minutes / outage.max_minutes) * 100}%` } as React.CSSProperties}
                      onChange={(event) => { setPlaying(false); setMinutes(Number(event.target.value)); }}
                    />
                    <div className="marks" aria-hidden="true">
                      {outage.steps.slice(1).map((item) => (
                        <i key={item.after_minutes} className={minutes > item.after_minutes ? "passed" : undefined} style={{ left: `${(item.after_minutes / outage.max_minutes) * 100}%` }}>
                          {duration(item.after_minutes)}
                        </i>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
              <div className={minutes ? "tally" : "tally waiting"} aria-live="polite">
                <p className={step.broken.length ? "hit" : undefined}><strong>{step.broken.length}</strong> of {map.links.filter((link) => link.vendor_id === outage.vendor_id).length} promises broken</p>
                <p className={step.owed !== "₹0" ? "hit" : undefined}><strong key={step.owed}>{step.owed}</strong> you owe</p>
                <p><strong key={step.claimable}>{step.claimable}</strong> you can claim</p>
              </div>
              <details className="how">
                <summary>How is this worked out?</summary>
                <p>
                {outage.promise_text
                  ? `This vendor only owes you a credit after ${outage.promise_text}.`
                  : "This vendor’s contract has no proven uptime promise, so there is nothing to claim."}{" "}
                Assumes the service stops with the vendor, for one outage in a 30-day month, and uses the credits written in your contracts.
                {!!step.amount_missing.length && ` No credit amount was found for ${step.amount_missing.join(", ")}.`}
                </p>
              </details>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

function NodeBody({ node, map, down, hit }: { node: MapNode; map: ContractMap; down: boolean; hit: boolean }) {
  const gaps = node.role === "customer"
    ? map.links.filter((link) => link.customer_id === node.id).reduce((sum, link) => sum + link.gaps.length, 0)
    : 0;
  return (
    <>
      <small>{node.role === "vendor" ? "Vendor" : "Customer"}</small>
      <strong>{node.name}</strong>
      <span>{node.uptime ? `${node.uptime} uptime` : "No uptime promise"}</span>
      {down && <em>Down</em>}
      {hit && <em>{node.credit ? `${node.credit} owed` : "Promise broken"}</em>}
      {!hit && !!gaps && <em className="quiet">{gaps} {gaps === 1 ? "gap" : "gaps"}</em>}
    </>
  );
}

function Connections(props: {
  vendors: MapNode[];
  customers: MapNode[];
  draft: Pair[];
  busy: boolean;
  onToggle: (pair: Pair) => void;
  onSave: () => void;
  onCancel: () => void;
}) {
  return (
    <div className="connections">
      <h2>Are these right?</h2>
      <p className="muted">
        {props.draft.length ? "Dashed threads are not saved yet. Nothing is used until you confirm." : "Tick the vendors each customer’s service needs."}
      </p>
      {props.customers.map((customer) => (
        <fieldset key={customer.id}>
          <legend>{customer.name} stops without</legend>
          {props.vendors.map((vendor) => {
            const pair = { customer_id: customer.id, vendor_id: vendor.id };
            const found = props.draft.find((item) => keyOf(item) === keyOf(pair));
            return (
              <label key={vendor.id} title={found?.reason}>
                <input type="checkbox" checked={!!found} onChange={() => props.onToggle(pair)} /> {vendor.name}
              </label>
            );
          })}
        </fieldset>
      ))}
      <div className="actions">
        <button className="primary" onClick={props.onSave} disabled={props.busy}>{props.busy ? "Saving…" : "Confirm connections"}</button>
        <button onClick={props.onCancel}>Cancel</button>
      </div>
    </div>
  );
}
