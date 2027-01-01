import { useEffect, useRef, useState, type ReactNode } from "react";
import { api, type Summary } from "./api";

export interface Progress extends Summary {
  /** An outage was played on the map. Nothing about it is saved on the server. */
  played: boolean;
}

type Step = { name: string; screen: string; asks: string; what: string; done: (now: Progress) => boolean };

/** The whole product in order. Each step uses what the one before it found. */
export const STEPS: Step[] = [
  {
    name: "Contracts",
    screen: "contracts",
    asks: "What was promised?",
    what: "AI reads your contracts and finds every promise, with the sentence that proves it.",
    done: (now) => now.read && !now.unread,
  },
  {
    name: "Check",
    screen: "sign",
    asks: "Can I keep it?",
    what: "Those promises are compared. Where you promised too much, you get better wording to ask for.",
    done: (now) => now.checked,
  },
  {
    name: "Outage",
    screen: "map",
    asks: "What if a vendor fails?",
    what: "Switch a vendor off and see which customers you let down, and what you owe.",
    done: (now) => now.played,
  },
  {
    name: "Deadlines",
    screen: "timeline",
    asks: "What is coming up?",
    what: "See the last day to say no before a contract renews by itself.",
    done: (now) => now.decided,
  },
];

const PLAYED = "clausechain.played";
const changed = () => dispatchEvent(new Event("clausechain:changed"));

export function markPlayed() {
  if (localStorage.getItem(PLAYED)) return;
  localStorage.setItem(PLAYED, "yes");
  changed();
}

export function useProgress(): Progress | undefined {
  const [now, setNow] = useState<Progress>();
  useEffect(() => {
    let latest = 0;
    const load = () => {
      const mine = ++latest;
      api.summary().then(
        (found) => mine === latest && setNow({ ...found, played: !!localStorage.getItem(PLAYED) }),
        () => undefined, // the pages work without it, so a failure here stays quiet
      );
    };
    load();
    addEventListener("clausechain:changed", load);
    return () => removeEventListener("clausechain:changed", load);
  }, []);
  return now;
}

interface Help {
  title: string;
  /** One sentence: what to do here now. */
  hint?: ReactNode;
  next?: { label: string; href: string };
}

function help(screen: string, now: Progress | undefined): Help {
  const empty = now?.contracts === 0;
  const samples = { label: "Load the sample contracts", href: "#/contracts/samples" };
  if (screen === "contracts") {
    const title = "What was promised?";
    if (now?.unread) return { title, hint: "AI is reading your contracts. This takes about half a minute." };
    if (now && !now.read) return { title, hint: "A promise has two sides. Add a contract from the other side too." };
    return {
      title,
      hint: "Every promise is tied to the sentence that proves it. Click one to follow its string.",
      next: now && { label: "Next: can I keep it?", href: "#/sign" },
    };
  }
  if (screen === "sign") {
    const title = "Can I keep what I promise?";
    if (empty) return { title, next: samples };
    if (!now?.checked) return { title, hint: "Pick a customer. Their contract is compared with your vendors’ contracts." };
    if (!now.fixed) return { title, hint: "Red means you promised a customer more than your vendor promised you." };
    return { title, hint: "Your email is ready at the bottom. Nothing is sent for you.", next: { label: "Next: what if a vendor fails?", href: "#/map" } };
  }
  if (screen === "map") {
    const title = "What if a vendor fails?";
    if (empty) return { title, next: samples };
    if (now?.played) return { title, next: { label: "Next: what is coming up?", href: "#/timeline" } };
    return { title, hint: now?.unlinked ? "First, connect each customer to the vendor they depend on." : undefined };
  }
  if (screen === "timeline") {
    const title = "What is coming up?";
    if (empty) return { title, next: samples };
    if (now?.decided) return { title, hint: "Your choice is saved, and its alert has stopped.", next: { label: "Finish", href: "#/start" } };
    return { title, hint: "A red dot is your last day to act." };
  }
  if (screen === "claim") return { title: "What can I claim back?" };
  if (screen === "review") return { title: "What needs my yes?", hint: "Nothing is used or sent until you say so." };
  return { title: "What has happened so far?" };
}

/** The top of every page: one question, one sentence, and where to go next. */
export function Head({ screen, now }: { screen: string; now?: Progress }) {
  const { title, hint, next } = help(screen, now);

  // Once it has scrolled away, the next step follows along in the corner.
  const box = useRef<HTMLElement>(null);
  const [away, setAway] = useState(false);
  useEffect(() => {
    if (!box.current) return;
    const watch = new IntersectionObserver(([entry]) => setAway(!entry?.isIntersecting));
    watch.observe(box.current);
    return () => watch.disconnect();
  }, []);

  return (
    <header className="head" ref={box}>
      <div>
        <h1>{title}</h1>
        {hint && <p aria-live="polite">{hint}</p>}
        {screen === "contracts" && !!now?.to_check && (
          <a className="unsure" href="#/review">AI is not sure about {now.to_check === 1 ? "1 fact" : `${now.to_check} facts`}. You decide</a>
        )}
      </div>
      {next && <a className="button primary" href={next.href}>{next.label}</a>}
      {next && away && <a className="button primary corner" href={next.href}>{next.label}</a>}
    </header>
  );
}

/** The only menu: four steps on one thread, ticked by what has really been done. */
export function Menu({ screen, now, onAsk }: { screen: string; now?: Progress; onAsk: () => void }) {
  const needs = (now?.to_check ?? 0) + (now?.waiting ?? 0);
  const here = (name: string) => (screen === name || (name === "map" && screen === "claim") ? ("page" as const) : undefined);
  return (
    <nav aria-label="Main">
      <a className="plain" href="#/start" aria-current={here("start")}>Start here</a>
      <ol>
        {STEPS.map((step, index) => {
          const done = !!now && step.done(now);
          return (
            <li key={step.name} className={done ? "done" : undefined}>
              <a href={`#/${step.screen}`} aria-current={here(step.screen)}>
                <i aria-hidden="true">{done ? "✓" : index + 1}</i>
                <span>{step.name}{done && <span className="sr-only"> (done)</span>}<small>{step.asks}</small></span>
                {step.screen === "timeline" && !!now?.alerts && <b className="count-badge">{now.alerts}<span className="sr-only"> to decide soon</span></b>}
              </a>
            </li>
          );
        })}
      </ol>
      <div className="nets">
        <button className="ask-open" onClick={onAsk}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h16v11H11l-4.5 4v-4H4z" /><path d="M8.5 10.5h.01M12 10.5h.01M15.5 10.5h.01" /></svg>
          <span>Ask<small>In your own words</small></span>
        </button>
        <p>You stay in control</p>
        <a className={needs ? "waiting" : undefined} href="#/review" aria-current={here("review")}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l8 3v6c0 4.5-3.2 7.7-8 9-4.8-1.3-8-4.5-8-9V6z" /><path d="M8.5 12l2.5 2.5 4.5-5" /></svg>
          <span>To check<small>{!now ? "Needs your yes" : needs ? "Needs your yes" : "Nothing is waiting"}</small></span>
          {!!needs && <b>{needs}</b>}
        </a>
        <a href="#/audit" aria-current={here("audit")}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 6h12M8 12h12M8 18h8" /><path d="M4 6h.01M4 12h.01M4 18h.01" /></svg>
          <span>Audit log<small>{now?.recorded ? "Steps recorded" : "Records every step"}</small></span>
          {!!now?.recorded && <b>{now.recorded}</b>}
        </a>
      </div>
    </nav>
  );
}
