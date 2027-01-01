import { STEPS, type Progress } from "./Guide";

const WORDS = [
  ["Vendor", "A company you pay. Here, the one that runs your servers."],
  ["Customer", "A company that pays you."],
  ["Uptime", "How much of the month a service must be working. 99.9% allows 43 minutes off."],
  ["Gap", "A promise you make that your vendor does not make to you."],
];

/** Where a first-time visitor lands: who they are in the sample story, and what to do. */
export function Start({ now }: { now?: Progress }) {
  const next = now && STEPS.find((step) => !step.done(now));
  const begun = !!now?.contracts;
  const count = now ? STEPS.filter((step) => step.done(now)).length : 0;

  return (
    <section className="page begin">
      <div className="story">
        <div>
          <h1>{begun && !next ? <>That is the whole story. <em>Now try yours.</em></> : <>Imagine you run a <em>small software company.</em></>}</h1>
          <p>
            {begun && !next
              ? "You read the contracts, found the promises you could not keep, asked for better wording, tested an outage and dealt with a deadline."
              : "Your app runs on Nimbus Hosting’s servers. A big new customer, Meridian Retail, has sent you a contract. Each contract looks fine alone. Together, they do not fit."}
          </p>
          <div className="actions">
            {!begun && <a className="button primary" href="#/contracts/samples">Start with the sample contracts</a>}
            {begun && next && <a className="button primary" href={`#/${next.screen}`}>{count ? "Continue" : "Go"} to step {STEPS.indexOf(next) + 1}: {next.name}</a>}
            {begun && !next && <a className="button primary" href="#/contracts">Add my own contract</a>}
            {!begun && <a className="button" href="#/contracts">Use my own</a>}
          </div>
          <p className="muted">{begun ? `${count} of ${STEPS.length} steps done.` : "Four steps, about three minutes. The companies are fictional."}</p>
        </div>
        <Picture />
      </div>

      <ol className="path">
        {STEPS.map((step, index) => {
          const done = !!now && step.done(now);
          return (
            <li key={step.name} className={done ? "done" : begun && step === next ? "next" : undefined}>
              <a href={begun ? `#/${step.screen}` : "#/contracts/samples"}>
                <small>{step.name}</small>
                <i aria-hidden="true">{done ? "✓" : index + 1}</i>
                <h2>{step.asks}{done && <span className="sr-only"> (done)</span>}</h2>
                <p>{step.what}</p>
              </a>
            </li>
          );
        })}
      </ol>

      <details className="how words-list">
        <summary>What do vendor, uptime and gap mean?</summary>
        <dl>{WORDS.map(([word, meaning]) => <div key={word}><dt>{word}</dt><dd>{meaning}</dd></div>)}</dl>
      </details>
    </section>
  );
}

/** Vendor, you, customer: the thread below you frays because it promises less. */
function Picture() {
  return (
    <div className="picture" role="img" aria-label="You promise Meridian Retail 99.9% uptime, but Nimbus Hosting only promises you 99.5%.">
      <div className="who"><small>Your customer</small><strong>Meridian Retail</strong></div>
      <div className="cable"><svg viewBox="0 0 20 80" preserveAspectRatio="none"><path pathLength="1" d="M10 0C2 27 18 53 10 80" /></svg><p>You promise <b>99.9%</b> uptime</p></div>
      <div className="who you"><small>You</small><strong>Kitebase</strong></div>
      <div className="cable weak"><svg viewBox="0 0 20 80" preserveAspectRatio="none"><path pathLength="1" d="M10 0C2 27 18 53 10 80" /></svg><p>You only get <b>99.5%</b></p></div>
      <div className="who"><small>Your vendor</small><strong>Nimbus Hosting</strong></div>
    </div>
  );
}
