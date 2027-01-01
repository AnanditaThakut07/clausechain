import { useEffect, useRef, useState, type ReactNode } from "react";
import { api, type Summary } from "./api";

export interface Progress extends Summary {
  /** An outage was played on the map. Nothing about it is saved on the server. */
  played: boolean;
}

type Step = { name: string; screen: string; what: string; done: (now: Progress) => boolean };

export const STEPS: Step[] = [
  {
    name: "Read",
    screen: "contracts",
    what: "AI reads each contract and pulls out the dates, the money and the promises. Click any of them to see the sentence it came from.",
    done: (now) => now.read && !now.unread,
  },
  {
    name: "Check",
    screen: "sign",
    what: "Pick a customer. ClauseChain compares what you promise them with what your vendors promise you.",
    done: (now) => now.checked,
  },
  {
    name: "Fix",
    screen: "sign",
    what: "Get new wording for each promise you cannot keep, and a polite email that asks for the change.",
    done: (now) => now.fixed,
  },
  {
    name: "Test",
    screen: "map",
    what: "Switch a vendor off and watch which promises break, and what it costs you.",
    done: (now) => now.played,
  },
  {
    name: "Track",
    screen: "timeline",
    what: "See every deadline, and the last day to say no before a contract renews by itself.",
    done: (now) => now.decided,
  },
];

const PLAYED = "clausechain.played";
const HIDDEN = "clausechain.guide-hidden";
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
  /** What this page is for. */
  about: string;
  /** What to do here now. */
  todo?: ReactNode;
  next?: { label: string; href: string };
}

function help(screen: string, now: Progress | undefined): Help {
  const samples = { label: "Load the sample contracts", href: "#/contracts/samples" };
  if (screen === "contracts") {
    const about = "Every contract you have, and what each one says.";
    if (!now?.contracts) return { about, todo: <>Press <b>Try 5 sample contracts</b> to begin, or add your own.</> };
    if (now.unread) return { about, todo: "AI is reading your contracts one by one. This takes about half a minute." };
    if (!now.read) return { about, todo: <>A promise has two sides. Press <b>Add contract</b> to add the other one.</> };
    return {
      about,
      todo: "Click any term on the left. The red thread leads to the exact sentence it came from.",
      next: { label: "Next: check a promise", href: "#/sign" },
    };
  }
  if (screen === "sign") {
    const about = "One customer’s contract against your vendors’ contracts.";
    if (now && !now.contracts) return { about, next: samples };
    if (!now?.checked) return { about, todo: <>Press <b>Check this contract</b>, tick the vendors this customer’s service needs, then run the checks.</> };
    if (!now.fixed) return { about, todo: <>Red means you promise more than you can keep. Press <b>Write the fixes for me</b>, then <b>Use this wording</b> if you agree.</> };
    return {
      about,
      todo: "The wording you approved is in the email at the bottom. Copy it and send it yourself. ClauseChain never sends anything.",
      next: { label: "Next: test an outage", href: "#/map" },
    };
  }
  if (screen === "map") {
    const about = "Which customers depend on which vendor.";
    if (now && !now.contracts) return { about, next: samples };
    if (now?.played) return { about, todo: "Drag the slider to try a shorter or longer outage.", next: { label: "Next: see your deadlines", href: "#/timeline" } };
    if (now?.unlinked) return { about, todo: <>Press <b>Connect my contracts</b>. Check what the AI suggests, then confirm it.</> };
    return { about, todo: <>Press <b>Play the outage</b> and watch the threads break.</> };
  }
  if (screen === "timeline") {
    const about = "Every date in your contracts, in one place.";
    if (now && !now.contracts) return { about, next: samples };
    if (now?.decided) return { about, todo: "Your choice is saved, and its alert has stopped.", next: { label: "Finish", href: "#/start" } };
    return { about, todo: <>A red dot is the last day to stop a renewal. Pick one, then choose <b>I sent the notice</b> or <b>Let it renew</b>.</> };
  }
  if (screen === "review") {
    return {
      about: "When the AI cannot prove a value, it asks you here.",
      todo: now?.to_check ? "Compare the value with the sentence beside it, then say if it is right." : undefined,
    };
  }
  return { about: "A record of everything the AI did and everything you decided." };
}

/** The path through the app. It sits on top of every page and ticks itself as things get done. */
export function Guide({ screen, now }: { screen: string; now?: Progress }) {
  const [hidden, setHidden] = useState(() => !!localStorage.getItem(HIDDEN));
  const { about, todo, next } = help(screen, now);
  const here = STEPS.findIndex((step) => step.screen === screen && !(now && step.done(now)));
  const current = here >= 0 ? here : STEPS.findLastIndex((step) => step.screen === screen);

  // Once the guide has scrolled away, its next step follows along in the corner.
  const box = useRef<HTMLElement>(null);
  const [away, setAway] = useState(false);
  useEffect(() => {
    if (!box.current) return setAway(false);
    const watch = new IntersectionObserver(([entry]) => setAway(!entry?.isIntersecting));
    watch.observe(box.current);
    return () => watch.disconnect();
  }, [hidden]);

  function toggle() {
    if (hidden) localStorage.removeItem(HIDDEN);
    else localStorage.setItem(HIDDEN, "yes");
    setHidden(!hidden);
  }

  if (hidden) return <button className="guide-show" onClick={toggle}>Show the guide</button>;
  return (
    <aside className="guide" aria-label="Guide" ref={box}>
      <ol>
        {STEPS.map((step, index) => (
          <li key={step.name} className={now && step.done(now) ? "done" : undefined}>
            <a href={`#/${step.screen}`} aria-current={index === current ? "step" : undefined}>
              <i aria-hidden="true">{index + 1}</i>
              {step.name}
              {now && step.done(now) && <span className="sr-only"> (done)</span>}
            </a>
          </li>
        ))}
      </ol>
      <div className="guide-now">
        <p aria-live="polite"><strong>{about}</strong> {todo}</p>
        {next && <a className="button primary" href={next.href}>{next.label}</a>}
        <button className="guide-hide" onClick={toggle}>Hide guide</button>
      </div>
      {next && away && <a className="button primary guide-next" href={next.href}>{next.label}</a>}
    </aside>
  );
}
