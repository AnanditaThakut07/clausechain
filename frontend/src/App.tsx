import { useEffect, useState } from "react";
import { Audit } from "./Audit";
import { Contracts } from "./Contracts";
import { Front } from "./Front";
import { Guide, useProgress } from "./Guide";
import { Network } from "./Network";
import { Light } from "./Light";
import { Review } from "./Review";
import { Sign } from "./Sign";
import { Start } from "./Start";
import { Timeline } from "./Timeline";

const SCREENS = { start: "Start here", contracts: "Contracts", sign: "Can I sign?", map: "Contract map", timeline: "Timeline", review: "To check", audit: "Audit log" } as const;
type Screen = keyof typeof SCREENS;

/** The plain address is the front page. Others look like #/timeline or #/contracts/<contract id>/<term key>. */
function route() {
  if (location.hash.length < 3) return { screen: "front" as const };
  const [name = "", contract, term] = location.hash.slice(2).split("/");
  return { screen: name in SCREENS ? (name as Screen) : "contracts", contract, term };
}

export function App() {
  const [{ screen, contract, term }, setRoute] = useState(route);
  useEffect(() => {
    const update = () => setRoute((old) => {
      const next = route();
      if (next.screen !== old.screen) scrollTo(0, 0);
      return next;
    });
    addEventListener("hashchange", update);
    return () => removeEventListener("hashchange", update);
  }, []);

  const now = useProgress();
  const counts: Partial<Record<Screen, number>> = { timeline: now?.alerts, review: now?.to_check };

  if (screen === "front") return <><Light /><Front /></>;

  return (
    <div className="app">
      <Light />
      <header className="rail">
        <a className="brand" href="#/">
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
        {screen !== "start" && <Guide screen={screen} now={now} />}
        {screen === "start" && <Start now={now} />}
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
