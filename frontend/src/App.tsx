import { useEffect, useRef, useState } from "react";
import { api } from "./api";
import { Audit } from "./Audit";
import { Contracts } from "./Contracts";
import { Network } from "./Network";
import { Review } from "./Review";
import { Sign } from "./Sign";
import { Timeline } from "./Timeline";

const SCREENS = { contracts: "Contracts", map: "Contract map", sign: "Can I sign?", timeline: "Timeline", review: "To check", audit: "Audit log" } as const;
type Screen = keyof typeof SCREENS;

/** Addresses look like #/timeline or #/contracts/<contract id>/<term key>. */
function route() {
  const [name = "", contract, term] = location.hash.slice(2).split("/");
  return { screen: name in SCREENS ? (name as Screen) : "contracts", contract, term };
}

export function App() {
  const [{ screen, contract, term }, setRoute] = useState(route);
  useEffect(() => {
    const update = () => setRoute(route());
    addEventListener("hashchange", update);
    return () => removeEventListener("hashchange", update);
  }, []);

  const light = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // Written straight to the element, so moving the mouse never re-renders the page.
    const move = (event: PointerEvent) => {
      if (event.pointerType !== "mouse" || !light.current) return;
      light.current.style.translate = `${event.clientX}px ${event.clientY}px`;
      light.current.style.opacity = "1";
    };
    const leave = () => { if (light.current) light.current.style.opacity = "0"; };
    addEventListener("pointermove", move, { passive: true });
    document.documentElement.addEventListener("pointerleave", leave);
    return () => {
      removeEventListener("pointermove", move);
      document.documentElement.removeEventListener("pointerleave", leave);
    };
  }, []);

  const [counts, setCounts] = useState<Partial<Record<Screen, number>>>({});
  useEffect(() => {
    const load = () =>
      api.summary().then(
        (found) => setCounts({ timeline: found.alerts, review: found.to_check }),
        () => undefined, // the badges are extra, so a failure here stays quiet
      );
    load();
    addEventListener("clausechain:changed", load);
    return () => removeEventListener("clausechain:changed", load);
  }, []);

  return (
    <div className="app">
      <div className="light" ref={light} aria-hidden="true" />
      <header className="rail">
        <a className="brand" href="#/contracts">
          <img src="/favicon.svg" alt="" width="30" height="30" />
          ClauseChain
        </a>
        <nav aria-label="Main">
          {(Object.keys(SCREENS) as Screen[]).map((name) => (
            <a key={name} href={`#/${name}`} aria-current={screen === name ? "page" : undefined}>
              {SCREENS[name]}
              {!!counts[name] && <b className="count-badge">{counts[name]}</b>}
            </a>
          ))}
        </nav>
        <p className="rail-note">Supports your decisions. Does not give legal advice.</p>
      </header>
      <main>
        {screen === "contracts" && <Contracts openId={contract} openTerm={term} />}
        {screen === "map" && <Network />}
        {screen === "sign" && <Sign openId={contract} />}
        {screen === "timeline" && <Timeline />}
        {screen === "review" && <Review />}
        {screen === "audit" && <Audit />}
      </main>
    </div>
  );
}
