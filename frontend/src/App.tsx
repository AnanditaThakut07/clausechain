import { useEffect, useState } from "react";
import { Ask } from "./Ask";
import { Audit } from "./Audit";
import { Claim } from "./Claim";
import { Contracts } from "./Contracts";
import { Front } from "./Front";
import { Head, Menu, useProgress } from "./Guide";
import { Network } from "./Network";
import { Light } from "./Light";
import { Review } from "./Review";
import { Sign } from "./Sign";
import { Start } from "./Start";
import { Timeline } from "./Timeline";
import { Kadi } from "./Kadi";
import { startTour, Tour, useTour } from "./Tour";

const SCREENS = ["start", "contracts", "sign", "map", "claim", "timeline", "review", "audit"] as const;
type Screen = (typeof SCREENS)[number];

/** The plain address is the front page. Others look like #/timeline or #/contracts/<contract id>/<term key>. */
function route() {
  if (location.hash.length < 3) return { screen: "front" as const };
  const [name = "", contract, term] = location.hash.slice(2).split("/");
  return { screen: SCREENS.find((known): known is Screen => known === name) ?? "contracts", contract, term };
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
  const [asking, setAsking] = useState(false);
  const tour = useTour(now?.contracts);

  if (screen === "front") return <><Light /><Front /></>;

  return (
    <div className="app">
      <Light />
      <header className="rail">
        <a className="brand" href="#/">
          <img src="/favicon.svg" alt="" width="30" height="30" />
          ClauseChain
        </a>
        <Menu screen={screen} now={now} onAsk={() => setAsking(true)} />
        {screen !== "start" && tour.able && tour.step === undefined && (
          <button className="call-kadi" onClick={startTour}><Kadi /><span>Show me around</span></button>
        )}
        <p className="rail-note">Supports your decisions. Does not give legal advice.</p>
      </header>
      <main>
        {screen !== "start" && !(screen === "contracts" && now?.contracts === 0) && <Head key={screen} screen={screen} now={now} />}
        {screen === "start" && <Start now={now} />}
        {screen === "contracts" && <Contracts openId={contract} openTerm={term} />}
        {screen === "map" && <Network />}
        {screen === "claim" && <Claim key={contract} vendorId={contract} claimId={term} />}
        {screen === "sign" && <Sign openId={contract} />}
        {screen === "timeline" && <Timeline />}
        {screen === "review" && <Review />}
        {screen === "audit" && <Audit />}
      </main>
      <Ask open={asking} onClose={() => setAsking(false)} />
      {tour.step !== undefined && screen !== "start" && <Tour index={tour.step} go={tour.go} />}
    </div>
  );
}
