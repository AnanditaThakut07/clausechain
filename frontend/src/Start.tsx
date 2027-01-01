import { useEffect } from "react";
import type { Progress } from "./Guide";
import { Kadi } from "./Kadi";
import { startTour } from "./Tour";

/** The first thing a new visitor sees: who they are in the story, and who will show them around. */
export function Start({ now }: { now?: Progress }) {
  const begun = !!now?.contracts;
  useEffect(() => { if (begun) location.replace("#/contracts"); }, [begun]);

  return (
    <section className="page begin">
      <div className="story">
        <div>
          <div className="hello">
            <span><Kadi mood="happy" /></span>
            <p>Hi, I’m Kadi. I’ll show you around.</p>
          </div>
          <h1>Imagine you run a <em>small software company.</em></h1>
          <p>A big customer wants you to sign today. Can you keep what you are about to promise?</p>
          <div className="actions">
            <button className="primary" onClick={startTour}>Show me</button>
            <a className="button" href="#/contracts">Use my own contracts</a>
          </div>
          <p className="muted">A minute or two, with sample contracts. The companies are fictional.</p>
        </div>
        <Picture />
      </div>
    </section>
  );
}

/** Vendor, you, customer: the thread below you frays because it promises less. */
function Picture() {
  return (
    <div className="picture" role="img" aria-label="You promise Meridian Retail 99.9% uptime, but Nimbus Hosting only promises you 99.5%.">
      <div className="who"><small>Your customer</small><strong>Meridian Retail</strong></div>
      <div className="cable"><svg viewBox="0 0 20 80" preserveAspectRatio="none"><path pathLength="1" d="M10 0C2 27 18 53 10 80" /></svg><p>You promise <b>99.9%</b> uptime</p></div>
      <div className="who us"><small>You</small><strong>Kitebase</strong></div>
      <div className="cable weak"><svg viewBox="0 0 20 80" preserveAspectRatio="none"><path pathLength="1" d="M10 0C2 27 18 53 10 80" /></svg><p>You only get <b>99.5%</b></p></div>
      <div className="who"><small>Your vendor</small><strong>Nimbus Hosting</strong></div>
    </div>
  );
}
