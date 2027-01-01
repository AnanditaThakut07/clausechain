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
      hint: "Click a fact to see the sentence that proves it.",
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
    if (now?.played) return { title, hint: "Drag the slider to try a shorter or longer outage.", next: { label: "Next: what is coming up?", href: "#/timeline" } };
    return { title, hint: now?.unlinked ? "First, connect each customer to the vendor they depend on." : "Each line is a customer who depends on that vendor. Play the outage to see what breaks." };
  }
  if (screen === "timeline") {
    const title = "What is coming up?";
    if (empty) return { title, next: samples };
    if (now?.decided) return { title, hint: "Your choice is saved, and its alert has stopped.", next: { label: "Finish", href: "#/start" } };
    return { title, hint: "A red dot is your last day to stop a contract from renewing." };
  }
  if (screen === "review") return { title: "Is this right?", hint: now?.to_check ? "The AI could not prove these, so they are not used until you decide." : undefined };
  return { title: "What has happened so far?", hint: "Everything the AI did and everything you decided." };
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
      </div>
      {next && <a className="button primary" href={next.href}>{next.label}</a>}
      {next && away && <a className="button primary corner" href={next.href}>{next.label}</a>}
    </header>
  );
}

/** The only menu: four steps on one thread, ticked by what has really been done. */
export function Menu({ screen, now }: { screen: string; now?: Progress }) {
  const here = (name: string) => (screen === name ? ("page" as const) : undefined);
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
      <div className="extras">
        <a className="plain" href="#/review" aria-current={here("review")}>To check{!!now?.to_check && <b className="count-badge">{now.to_check}</b>}</a>
        <a className="plain" href="#/audit" aria-current={here("audit")}>Audit log</a>
      </div>
    </nav>
  );
}
