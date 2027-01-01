import { useEffect, useState } from "react";
import { Audit } from "./Audit";
import { Contracts } from "./Contracts";

const SCREENS = { contracts: "Contracts", audit: "Audit log" } as const;
type Screen = keyof typeof SCREENS;

function currentScreen(): Screen {
  const name = location.hash.slice(2);
  return name in SCREENS ? (name as Screen) : "contracts";
}

export function App() {
  const [screen, setScreen] = useState(currentScreen);
  useEffect(() => {
    const update = () => setScreen(currentScreen());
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
      <main>{screen === "audit" ? <Audit /> : <Contracts />}</main>
    </div>
  );
}
