import { useEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from "react";
import accuracy from "./accuracy.json";
import type { Finding, SignCheck } from "./api";
import { Evidence } from "./Evidence";
import example from "./example.json";
import { Rope, type Moment } from "./Rope";
import { Stage, type StageLink } from "./Stage";

/**
 * The front page. It needs no server, so it shows at once even while the free one wakes up.
 * Every value on it comes from the sample contracts, and the graph is a saved result of a real check.
 */

const TRY = "#/start";
const RESULT: SignCheck = {
  id: "example", document_id: "meridian", status: "done", used_ai: true, vendors: [], steps: [], outdated: false,
  findings: example as Finding[],
  summary: "Every gap above comes from words found in the two contracts.",
};

const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

export function Front() {
  // The small name in the bar takes over when the large one scrolls away.
  const [named, setNamed] = useState(true);
  return (
    <div className="front">
      <header className={named ? "front-bar named" : "front-bar"}>
        <a className="brand" href="#/"><img src="/favicon.svg" alt="" width="30" height="30" /><span>ClauseChain</span></a>
        <a className="button" href="#/start">Open the app</a>
      </header>
      <main>
        <Opening onName={setNamed} />
        <Gap />
        <Outage />
        <Repair />
        <section className="band">
          <div className="band-head">
            <h2>Every answer leads back to the words.</h2>
            <p>This is the real result for two sample contracts. Pick any step to follow it back to the sentence it came from.</p>
          </div>
          <Evidence check={RESULT} title="5 promises are not backed" example />
        </section>
        <Tested />
        <Moments />
        <Ending />
      </main>
      <footer className="front-foot">
        <p>All companies here are fictional. ClauseChain supports your decisions and does not give legal advice.</p>
        <p>Made by Anandita Thakur for the Product Space Agentic AI Hackathon ’27. <a href="https://github.com/AnanditaThakut07/clausechain">See the code</a></p>
      </footer>
    </div>
  );
}

const VENDOR = (value: ReactNode) => (
  <><small>Nimbus Hosting promises you</small><p>The Supplier shall keep each hosted server available for at least {value} of each calendar month.</p></>
);
const CUSTOMER = (value: ReactNode) => (
  <><small>You promise Meridian Retail</small><p>The Provider shall keep the platform available for at least {value} of each calendar month.</p></>
);

const LINES: Record<Moment, string> = {
  whole: "While it works, nobody looks.",
  fraying: "Then your vendor has a bad day.",
  thread: "And your promise hangs by a thread.",
};

/** A word that rises into place. */
function Rise({ children, after = 0 }: { children: string; after?: number }) {
  return <span className="rise"><span style={{ animationDelay: `${0.1 + after}s` }}>{children}</span></span>;
}

/** What the vendor promised on the left, what you promised on the right, and the rope between them. */
function Opening({ onName }: { onName: (shown: boolean) => void }) {
  const name = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    const watch = new IntersectionObserver(([entry]) => onName(entry!.isIntersecting), { rootMargin: "-70px 0px 0px" });
    watch.observe(name.current!);
    return () => watch.disconnect();
  }, [onName]);
  const [moment, setMoment] = useState<Moment>("whole");
  const story = () => document.getElementById("outage")?.scrollIntoView({ behavior: calm() ? "auto" : "smooth" });

  return (
    <section className={`opening ${moment}`}>
      <h1 ref={name} aria-label="ClauseChain"><Rise>Clause</Rise><em><Rise after={0.15}>Chain</Rise></em></h1>
      <p className="tagline">Before you promise it, <em>check you can keep it.</em></p>
      <div className="rope-wrap">
        <Rope onMoment={setMoment} />
        <p className="tag"><strong>99.5%</strong> your vendor promises you</p>
        <p className="tag"><strong>99.9%</strong> you promise your customer</p>
        <p className="rope-line" key={moment} aria-hidden="true">{LINES[moment]}</p>
      </div>
      <div className="opening-foot">
        <p>ClauseChain reads your customer and vendor contracts together, and finds the promises you cannot keep before you sign them.</p>
        <div className="actions">
          <a className="button primary" href={TRY}>Try it with sample contracts</a>
          <button onClick={story}>Watch a promise break</button>
        </div>
      </div>
    </section>
  );
}

const ALLOWED = { customer: 43, vendor: 216 }; // minutes of downtime in a 30-day month

/** The gap between two promises, drawn to scale. It plays by itself when it comes into view. */
function Gap() {
  const box = useRef<HTMLElement>(null);
  const [part, setPart] = useState(calm() ? 1 : 0);
  useEffect(() => {
    if (calm()) return;
    let frame = 0;
    const watch = new IntersectionObserver(([entry]) => {
      if (!entry!.isIntersecting) return;
      watch.disconnect();
      const began = performance.now();
      const count = (now: number) => {
        const done = Math.min(Math.max((now - began - 700) / 1500, 0), 1);
        setPart(1 - (1 - done) ** 3);
        if (done < 1) frame = requestAnimationFrame(count);
      };
      frame = requestAnimationFrame(count);
      box.current!.classList.add("seen");
    }, { threshold: 0.45 });
    watch.observe(box.current!);
    return () => {
      watch.disconnect();
      cancelAnimationFrame(frame);
    };
  }, []);
  const gap = Math.round((ALLOWED.vendor - ALLOWED.customer) * part);

  return (
    <section className={calm() ? "gap-view seen" : "gap-view"} ref={box} style={{ "--share": ALLOWED.customer / ALLOWED.vendor } as CSSProperties}>
      <h2>99.9% and 99.5% look the same. <em>They are not.</em></h2>
      <div className="cords">
        <p>Your customer allows <strong>43 minutes</strong> of downtime a month</p>
        <div className="cord short" aria-hidden="true" />
        <p>Your vendor allows itself <strong>3 hours 36 minutes</strong></p>
        <div className="cord long" aria-hidden="true"><i /></div>
        <div className="yours">
          <p><strong>{Math.floor(gap / 60)} h {String(gap % 60).padStart(2, "0")} min</strong> is yours to pay for</p>
        </div>
      </div>
    </section>
  );
}

const CUSTOMERS = [
  { id: "a", name: "Meridian Retail", uptime: "99.9%", limit: 43, credit: 100_000 },
  { id: "b", name: "Kavya Foods", uptime: "99.9%", limit: 43, credit: 60_000 },
  { id: "c", name: "Lumen Clinics", uptime: "99.7%", limit: 130, credit: 40_000 },
];
const LENGTH = 200; // minutes, still inside what the vendor allows itself
const BEATS = [
  { from: 0, title: "Three customers. One vendor.", text: "You promised each of them their service would stay up. All three run on Nimbus Hosting." },
  { from: 1, title: "Nimbus goes down.", text: "You cannot fix it. You can only wait, while your own promises run out of time." },
  { from: 44, title: "Two promises snap.", text: "Meridian and Kavya were promised 99.9%. That allows 43 minutes of downtime in a month." },
  { from: 131, title: "Then the third.", text: "Lumen was promised 99.7%. That allows 130 minutes. Now you owe all three." },
  { from: LENGTH, title: "Your vendor owes you nothing.", text: "It promised 99.5%, so it is still inside its own contract. You pay the ₹2,00,000 yourself." },
];

/** How far the page has scrolled through a tall section, from 0 to 1. */
function useScrolled(section: RefObject<HTMLElement | null>, onChange: (part: number) => void) {
  const latest = useRef(onChange);
  latest.current = onChange;
  useEffect(() => {
    const read = () => {
      const { top, height } = section.current!.getBoundingClientRect();
      latest.current(Math.min(Math.max(-top / (height - innerHeight), 0), 1));
    };
    read();
    addEventListener("scroll", read, { passive: true });
    addEventListener("resize", read);
    return () => {
      removeEventListener("scroll", read);
      removeEventListener("resize", read);
    };
  }, []);
}

/** Scrolling runs the clock of one outage, forwards and back. */
function Outage() {
  const section = useRef<HTMLElement>(null);
  const [minutes, setMinutes] = useState(0);
  useScrolled(section, (part) => setMinutes(Math.round(Math.min(Math.max((part - 0.06) / 0.8, 0), 1) * LENGTH)));

  const beat = BEATS.findLast((item) => minutes >= item.from)!;
  const broken = CUSTOMERS.filter((customer) => minutes > customer.limit);
  const owed = broken.reduce((sum, customer) => sum + customer.credit, 0);
  const links: StageLink[] = CUSTOMERS.map((customer) => ({
    id: customer.id, vendor: "v", customer: customer.id, state: "holds", broken: broken.includes(customer),
  }));

  return (
    <section className="outage-story" id="outage" ref={section} style={{ "--heat": minutes / LENGTH } as CSSProperties}>
      <div className="outage-view">
        <div className="outage-words">
          <p className="clock"><strong>{Math.floor(minutes / 60)}:{String(minutes % 60).padStart(2, "0")}</strong> hours down</p>
          <div className="beat" key={beat.from}>
            <h2>{beat.title}</h2>
            <p>{beat.text}</p>
          </div>
          <div className="tally">
            <p className={owed ? "hit" : undefined}><strong key={owed}>₹{owed.toLocaleString("en-IN")}</strong> you owe</p>
            <p><strong>₹0</strong> you can claim</p>
          </div>
        </div>
        <Stage
          live={false}
          links={links}
          nodes={[
            {
              id: "v", side: "vendor", label: "", tone: minutes ? "down" : undefined,
              body: <><small>Your vendor</small><strong>Nimbus Hosting</strong><span>99.5% uptime</span><em className={minutes ? undefined : "up"}>{minutes ? `Down ${minutes} min` : "Running"}</em></>,
            },
            ...CUSTOMERS.map((customer) => ({
              id: customer.id, side: "customer" as const, label: "", tone: broken.includes(customer) ? ("hit" as const) : undefined,
              body: <><small>Your customer</small><strong>{customer.name}</strong><span>{customer.uptime} uptime</span><em className={broken.includes(customer) ? undefined : "up"}>{broken.includes(customer) ? `₹${customer.credit.toLocaleString("en-IN")} owed` : "Promise kept"}</em></>,
            })),
          ]}
        />
      </div>
    </section>
  );
}

const STEPS = [
  { who: "AI reads", title: "It finds the promise.", text: "Add a PDF or Word contract. The AI finds the terms that matter, and every one must come with the exact sentence. If the sentence is not in the contract, the term goes to you to check." },
  { who: "Code compares", title: "It measures the gap.", text: "Dates, money and percentages are never left to the AI. Tested code compares both contracts and works out what an outage would cost." },
  { who: "AI rewrites", title: "It writes a clause you can keep.", text: "It changes as little as it can. Code then checks the new clause like any other contract, and sends it back if it does not close the gap." },
  { who: "You decide", title: "You ask, they agree.", text: "Approve the wording and a polite email is ready. ClauseChain never sends it. When they say yes, the thread joins again." },
];

/** One clause on its way from broken to agreed. The paper stays and the words beside it move on. */
function Repair() {
  const list = useRef<HTMLOListElement>(null);
  const [step, setStep] = useState(0);
  useEffect(() => {
    const read = () => {
      // On a phone the paper covers the top of the screen, so steps are read lower down.
      const line = innerHeight * (innerWidth > 860 ? 0.55 : 0.78);
      const items = [...list.current!.children];
      setStep(Math.max(items.findLastIndex((item) => item.getBoundingClientRect().top < line), 0));
    };
    read();
    addEventListener("scroll", read, { passive: true });
    return () => removeEventListener("scroll", read);
  }, []);
  const agreed = step === 3;

  return (
    <section className="repair">
      <div className="bench">
        <div className={`papers at-${step}`}>
          <div className="slip">
            {CUSTOMER(step < 2 ? <mark>99.9%</mark> : agreed ? <ins>99.5%</ins> : <><del>99.9%</del> <ins>99.5%</ins></>)}
          </div>
          <svg className="tie" viewBox="0 0 40 100" preserveAspectRatio="none" aria-hidden="true">
            {agreed ? <path key="whole" d="M20 0V100" /> : <><path d="M20 0C20 14 23 22 33 27" /><path d="M20 100C20 86 17 78 7 73" /></>}
          </svg>
          <div className="slip">{VENDOR(<mark>99.5%</mark>)}</div>
          <div className="signed" aria-hidden="true">
            <svg viewBox="0 0 220 70"><path pathLength={1} d="M8 52C22 20 34 6 38 12C43 20 24 56 30 56C37 56 48 18 56 18C62 18 50 54 57 54C66 54 72 36 80 36C86 36 74 54 83 54C92 54 96 30 104 32C109 34 99 54 108 54C117 54 124 10 133 8C141 7 121 54 131 55C142 56 146 38 154 38C160 38 152 54 161 53C174 51 186 34 212 30" /></svg>
            <p>Agreed by Meridian Retail</p>
          </div>
        </div>
      </div>
      <ol ref={list}>
        {STEPS.map((item, index) => (
          <li key={item.who} className={index === step ? "now" : undefined}>
            <p>{item.who}</p>
            <h2>{item.title}</h2>
            <p>{item.text}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}

const MOMENTS = [
  { when: "Before you sign", what: "Compare a customer contract with the vendor contracts it depends on. Uptime, breach notice, payment, notice to leave and liability.", link: "sign", name: "Check a promise" },
  { when: "While it runs", what: "See every renewal, payment and last day to cancel on one timeline, with alerts before a date passes.", link: "timeline", name: "See deadlines" },
  { when: "When it breaks", what: "Play an outage on the map of all your contracts. See whose promise breaks first and what it costs.", link: "map", name: "Test an outage" },
];

function Moments() {
  return (
    <section className="band moments">
      <h2>It stays useful after you sign.</h2>
      <ul>
        {MOMENTS.map((item) => (
          <li key={item.when}>
            <h3>{item.when}</h3>
            <p>{item.what}</p>
            <a href={`#/${item.link}`}>{item.name}</a>
          </li>
        ))}
      </ul>
      <p className="honest">
        <strong>When it is not sure, it says so.</strong> A term without proof is never used in a check.
        It waits for you, and everything you and the AI do is kept in the audit log.
      </p>
    </section>
  );
}

const total = (counts: Record<string, number>) => Object.values(counts).reduce((sum, count) => sum + count, 0);
const ASKED = total(accuracy.asked);
const ANSWERED = total(accuracy.found);
const HANDED = total(accuracy.shown_to_a_person);
const RESULTS = [
  { kind: "answered", count: ANSWERED, text: "answered, with the sentence that proves it" },
  { kind: "handed", count: HANDED, text: "not sure, so it showed you the sentence" },
  { kind: "missed", count: ASKED - ANSWERED - HANDED, text: "missed" },
];

/** One thread for every question the lawyers had answered, including the ones ClauseChain missed. */
function Tested() {
  const box = useRef<HTMLElement>(null);
  const [seen, setSeen] = useState(calm());
  const [only, setOnly] = useState<string | null>(null);
  useEffect(() => {
    const watch = new IntersectionObserver(([entry]) => {
      if (!entry!.isIntersecting) return;
      watch.disconnect();
      setSeen(true);
    }, { threshold: 0.35 });
    watch.observe(box.current!);
    return () => watch.disconnect();
  }, []);

  return (
    <section className={seen ? "band tested seen" : "band tested"} ref={box}>
      <div className="band-head">
        <h2>Tested on {accuracy.contracts} real contracts. <em>Misses included.</em></h2>
        <p>Lawyers had already marked the answers by hand. Each thread below is one question, such as “When does it end?”</p>
      </div>
      <div className={only ? `strands only-${only}` : "strands"} aria-hidden="true">
        {RESULTS.flatMap((result) => Array.from({ length: result.count }, (_, index) => <i key={`${result.kind}${index}`} className={result.kind} />))
          .map((strand, index) => <span key={index} style={{ "--at": index } as CSSProperties}>{strand}</span>)}
      </div>
      <ul className="strand-key">
        {RESULTS.map((result) => (
          <li key={result.kind} className={result.kind} onMouseEnter={() => setOnly(result.kind)} onMouseLeave={() => setOnly(null)}>
            <strong>{result.count}</strong> {result.text}
          </li>
        ))}
      </ul>
      <p className="tested-foot">
        When it showed a fact as proven, it matched the lawyers <strong>{total(accuracy.right)} times out of {total(accuracy.shown)}</strong>.{" "}
        <a href="https://github.com/AnanditaThakut07/clausechain#how-accurate-is-it">See how we tested</a>
      </p>
    </section>
  );
}

/** The rope from the opening, woven whole again. */
function Ending() {
  return (
    <section className="ending">
      <Rope mend />
      <h2>Make promises <em>that hold.</em></h2>
      <a className="button primary" href={TRY}>Try it with sample contracts</a>
      <p className="muted">Free, with no account. The samples are fictional, so nothing of yours is needed.</p>
    </section>
  );
}
