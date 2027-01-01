import { useEffect, useState } from "react";
import { Audit } from "./Audit";
import { Contracts } from "./Contracts";
import { Timeline } from "./Timeline";

const SCREENS = { contracts: "Contracts", timeline: "Timeline", audit: "Audit log" } as const;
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

  return (
    <div className="app">
      <header className="rail">
        <a className="brand" href="#/contracts">
          <img src="/favicon.svg" alt="" width="30" height="30" />
          ClauseChain
        </a>
        <nav aria-label="Main">
          {(Object.keys(SCREENS) as Screen[]).map((name) => (
            <a key={name} href={`#/${name}`} aria-current={screen === name ? "page" : undefined}>
              {SCREENS[name]}
            </a>
          ))}
        </nav>
        <p className="rail-note">Supports your decisions. Does not give legal advice.</p>
      </header>
      <main>
        {screen === "contracts" && <Contracts openId={contract} openTerm={term} />}
        {screen === "timeline" && <Timeline />}
        {screen === "audit" && <Audit />}
      </main>
    </div>
  );
}
