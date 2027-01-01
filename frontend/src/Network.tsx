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

  const vendorName = vendors.find((node) => node.id === outage?.vendor_id)?.name ?? "";
  /** Everyone in this outage, first to break at the top, and the vendor last. */
  const runners = outage && map
    ? [
        ...customers
          .filter((node) => map.links.some((link) => link.customer_id === node.id && link.vendor_id === outage.vendor_id))
          .sort((a, b) => (a.limit_minutes ?? Infinity) - (b.limit_minutes ?? Infinity)),
        ...vendors.filter((node) => node.id === outage.vendor_id),
      ]
    : [];
  const most = Math.max(1, ...(outage?.steps.map((item) => amountOf(item.owed)) ?? []));
  const share = (amount: string) => `${Math.min(100, (amountOf(amount) / most) * 100)}%`;

  /** What just happened, in one line. */
  function news(): string {
    const count = runners.length - 1;
    if (!minutes || !outage || !step) return `${count === 1 ? "1 customer runs" : `${count} customers run`} on ${vendorName}. What if it stops?`;
    const before = outage.steps[outage.steps.indexOf(step) - 1]?.broken ?? [];
    const fresh = step.broken.filter((id) => !before.includes(id)).map((id) => customers.find((node) => node.id === id)?.name);
    if (fresh.length) return `${fresh.join(" and ")}: promise broken`;
    if (step.broken.length) return amountOf(step.claimable) ? `Only now does ${vendorName} owe you anything` : `${vendorName} is past its limit`;
    return `${vendorName} is down. No promise is broken yet`;
  }

  const links: StageLink[] = draft
    ? draft.map((pair) => ({ id: keyOf(pair), vendor: pair.vendor_id, customer: pair.customer_id, state: "suggested" }))
    : (map?.links ?? []).map((link) => ({
        id: keyOf(link),
        vendor: link.vendor_id,
        customer: link.customer_id,
        state: link.gaps.length ? "strained" : link.unknown ? "plain" : "holds",
        quiet: link.vendor_id !== outage?.vendor_id,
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
          {outage && step && !draft && (
            <div className="ticker">
              {map.outages.length > 1 && (
                <div className="picker">
                  {map.outages.map((item) => (
                    <button key={item.vendor_id} aria-pressed={item === outage} onClick={() => choose(item.vendor_id)}>
                      {vendors.find((node) => node.id === item.vendor_id)?.name}
                    </button>
                  ))}
                </div>
              )}
              <p key={`${vendorName} ${step.after_minutes} ${!!minutes}`} className={step.broken.length ? "hit" : undefined} aria-live="polite">{news()}</p>
              {outage.promise_minutes !== null && (
                <a className="really" href={`#/claim/${outage.vendor_id}`}>Did this really happen? <b>Claim your money back</b></a>
              )}
            </div>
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
            {!!map.links.length && !draft && (
              <div className="legend">
                {links.some((link) => link.state === "holds") && <span className="holds">You can keep every promise</span>}
                {links.some((link) => link.state === "strained") && <span className="strained">You promised more than this vendor did</span>}
                {links.some((link) => link.state === "plain") && <span className="plain">Not settled</span>}
                {links.some((link) => link.broken) && <span className="broken">Promise broken</span>}
                <button className="fold" onClick={() => setDraft(map.links.map(({ customer_id, vendor_id }) => ({ customer_id, vendor_id })))}>Change connections</button>
              </div>
            )}
          </div>
          {draft && (
            <Connections vendors={vendors} customers={customers} draft={draft} busy={!!busy} onToggle={toggle} onSave={save} onCancel={() => setDraft(undefined)} />
          )}
          {outage && step && !draft && (
            <div className="outage">
              <div className="race">
                <div className="lead">
                  <button className={unlinked ? undefined : "primary"} onClick={play}>{playing ? "Pause" : minutes && minutes < outage.max_minutes ? "Carry on" : minutes ? "Play again" : "Play the outage"}</button>
                  <div className="line">
                    <input
                      type="range" min={0} max={outage.max_minutes} value={minutes}
                      aria-label={`How long ${vendorName} is down`} aria-valuetext={duration(minutes)}
                      style={{ "--done": `${(minutes / outage.max_minutes) * 100}%` } as React.CSSProperties}
                      onChange={(event) => { setPlaying(false); setMinutes(Number(event.target.value)); }}
                    />
                  </div>
                  <strong className="clock">{duration(minutes)}<small>down</small></strong>
                </div>
                {runners.map((node) => <Runner key={node.id} node={node} vendor={node.role === "vendor"} minutes={minutes} longest={outage.max_minutes} />)}
              </div>
              <div className="tally" aria-live="polite">
                <p className={step.broken.length ? "hit" : undefined}><strong key={step.broken.length}>{step.broken.length}</strong> of {runners.length - 1} promises broken</p>
                <p className={step.owed !== "₹0" ? "hit" : undefined}><strong key={step.owed}>{step.owed}</strong> you owe<i style={{ width: share(step.owed) }} /></p>
                <p className="back"><strong key={step.claimable}>{step.claimable}</strong> you get back<i style={{ width: share(step.claimable) }} /></p>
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

const amountOf = (text: string) => Number(text.replace(/[^\d.]/g, "")) || 0;

/** One promise against the clock: safe up to its limit, then red for as long as the outage lasts. */
function Runner({ node, vendor, minutes, longest }: { node: MapNode; vendor: boolean; minutes: number; longest: number }) {
  const limit = node.limit_minutes;
  const over = limit !== null && minutes > limit;
  const at = (value: number) => `${(Math.min(value, longest) / longest) * 100}%`;
  return (
    <div className={`runner ${vendor ? "vendor" : ""} ${over ? "over" : ""}`}>
      <span><b>{node.name}</b>{limit === null ? "promised no uptime" : `${vendor ? "pays you after" : "allows"} ${duration(limit)}`}</span>
      <div className="line">
        <div className="track-bar">
          {limit !== null && <i className="safe" style={{ width: at(limit) }} />}
          <i className="ran" style={{ width: at(limit === null ? minutes : Math.min(minutes, limit)) }} />
          {over && <i className="past" style={{ left: at(limit), width: at(minutes - limit) }} />}
          <i className="now" style={{ left: at(minutes) }} />
        </div>
      </div>
      <strong>{!over ? (limit === null ? "No promise" : vendor ? "Pays ₹0" : "Kept") : vendor ? `Pays ${node.credit ?? "₹0"}` : node.credit ? `You owe ${node.credit}` : "Broken"}</strong>
    </div>
  );
}

function NodeBody({ node, map, down, hit }: { node: MapNode; map: ContractMap; down: boolean; hit: boolean }) {
  const gaps = node.role === "customer"
    ? map.links.filter((link) => link.customer_id === node.id).reduce((sum, link) => sum + link.gaps.length, 0)
    : 0;
  return (
    <>
      <strong>{node.name}</strong>
      <span>{node.role === "vendor" ? "Vendor" : "Customer"}, {node.uptime ? `${node.uptime} uptime` : "no uptime promise"}</span>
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
