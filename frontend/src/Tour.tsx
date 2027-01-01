import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { api } from "./api";
import { Kadi, type Mood } from "./Kadi";

/**
 * Kadi shows a new visitor around. It ties its string to one real button at a time and waits for
 * a tap. The steps look at what is on the page, so nothing here is a fake copy of the product.
 */

const CUSTOMER = "Meridian Retail";
const AT = "clausechain.tour";
const PARTS = 6;
const SLOW = 25_000;
const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** The sample customer in the story. Its address is different in every browser. */
let meridian = "";

interface Step {
  part: number;
  /** The page this step belongs to, and how to get back to it. */
  page?: RegExp;
  back?: () => string;
  say: string | (() => string);
  /** Shown while the button is not there yet, for example while the AI is reading. */
  wait?: string;
  find: () => Element | null | undefined;
  /** True once the page shows the result. Without it, the step ends with a tap on the button. */
  done?: () => boolean;
  /** Setup that needs no decision from a visitor. Kadi presses the button. */
  self?: boolean;
  /** The bubble's own button, for a step that only shows something. */
  button?: { label: string; press: () => void };
  bright?: boolean;
  mood?: Mood;
}

const one = (selector: string) => document.querySelector(selector);
const named = (selector: string, words: RegExp) => [...document.querySelectorAll(selector)].find((item) => words.test(item.textContent ?? ""));
const at = (page: RegExp) => page.test(location.hash);
const CONTRACTS = /^#\/contracts/;
const SIGN = /^#\/sign/;
const MAP = /^#\/map/;
const REPLY = /^#\/contracts\/[^/]+\/changes/;
const check = () => `#/sign/${meridian}`;
const reply = () => `#/contracts/${meridian}/changes`;
/** If the AI had no suggestion, Kadi ticks the vendor that is right for the samples. */
const unticked = (form: string) => {
  const open = [...document.querySelectorAll(`${form} fieldset`)].find((group) => !group.querySelector("input:checked"));
  return open && [...open.querySelectorAll("label")].find((label) => /Nimbus/.test(label.textContent ?? ""));
};
const played = () => named(".race .lead button", /again/);

const STEPS: Step[] = [
  {
    part: 1, page: CONTRACTS, back: () => "#/contracts",
    say: "This big customer wants you to sign today. Tap their contract.",
    wait: "AI is reading the contract…",
    find: () => { const item = named(".contract", RegExp(CUSTOMER)); return item?.getAttribute("aria-pressed") === "true" ? null : item; },
    done: () => named(".contract", RegExp(CUSTOMER))?.getAttribute("aria-pressed") === "true" && !!one(".viewer .term.open"),
  },
  {
    part: 1, page: CONTRACTS, back: () => "#/contracts", bright: true,
    say: () => `${innerWidth > 860 ? "See the string? It ends at" : "Tap any fact later to see"} the exact words that prove the promise. Now tap Next.`,
    wait: "Every promise here comes with the exact words that prove it. AI is reading the rest…",
    find: () => named(".head a.button", /can I keep it/),
    done: () => at(SIGN),
  },
  {
    part: 2, page: SIGN, back: check, self: true,
    say: "I will lay this contract against your vendors’ contracts.",
    wait: "Opening the contract…",
    find: () => (location.hash === check() ? named(".ask button", /Check this contract/) : null),
    done: () => location.hash === check() && !!one(".vendors, .verdict"),
  },
  {
    part: 2, page: SIGN, back: check, self: true,
    say: "These are the vendors behind this promise.",
    wait: "Comparing the two contracts…",
    find: () => unticked(".vendors") ?? named(".vendors button", /Run the checks/),
    done: () => !!one(".verdict .urgent, .verdict .settled, .how"),
  },
  {
    part: 3, page: SIGN, back: check, mood: "worried",
    say: "Red means you promise more than your vendor promises you. Tap to get better wording.",
    wait: "AI is writing. Code checks every clause it writes…",
    find: () => named(".verdict button", /Write the fixes/),
    done: () => !!one(".fix .redline, .fix blockquote, #letters"),
  },
  {
    part: 3, page: SIGN, back: check,
    say: "Old words are crossed out, new ones are marked. Tap to approve. Nothing gets sent.",
    find: () => named(".fix button", /Use this wording/),
    done: () => !!one("#letters"),
  },
  {
    part: 4,
    say: "Good. Now a bad day: what if your vendor goes down?",
    find: () => one('.rail a[href="#/map"]'),
    done: () => at(MAP),
  },
  {
    part: 4, page: MAP, back: () => "#/map", self: true,
    say: "First, who depends on whom? I will connect them.",
    wait: "AI is matching customers to vendors…",
    find: () => named(".stage-cta button, .banner button", /Connect my contracts/),
    done: () => !!named(".network button", /Confirm connections/) || (!!one(".race") && !one(".network .banner")),
  },
  {
    part: 4, page: MAP, back: () => "#/map", self: true,
    say: "These are right for the samples.",
    find: () => unticked(".network") ?? named(".network button", /Confirm connections/),
    done: () => !!one(".race") && !one(".network .banner"),
  },
  {
    part: 4, page: MAP, back: () => "#/map",
    say: "Tap this, then watch the strings.",
    find: () => one(".race .lead button"),
  },
  {
    part: 4, page: MAP, back: () => "#/map", mood: "worried",
    say: () => {
      const [, owed, returned] = [...document.querySelectorAll(".tally strong")].map((item) => item.textContent);
      return `You owe ${owed}. Your vendor pays you ${returned}. That is why you check before you sign.`;
    },
    wait: "Watch the strings…",
    find: () => (played() ? one(".outage .tally") : null),
    button: { label: "What happens next?", press: () => { location.hash = reply(); } },
    done: () => at(REPLY),
  },
  {
    part: 5, page: REPLY, back: reply,
    say: "You asked for better wording. Tap to see what they sent back.",
    wait: "Comparing every sentence…",
    find: () => named(".terms button", /Try a sample reply/),
    done: () => !!one(".changes .change"),
  },
  {
    part: 5, page: REPLY, back: reply, mood: "worried", bright: true,
    say: "Look. They changed things you never asked for, and did not tell you.",
    find: () => one(".changes .term.open") ?? one(".changes .change"),
    button: { label: "Good to know", press: () => undefined },
  },
  {
    part: 6,
    say: "Last one. You can also just ask.",
    find: () => one(".ask-open"),
    done: () => !!one("dialog.asker[open]"),
  },
  {
    part: 6,
    say: "Tap a question.",
    wait: "Looking for the exact words…",
    find: () => named("dialog.asker[open] .tries button", /leave/) ?? one("dialog.asker[open] .tries button"),
    done: () => !!one("dialog.asker[open] .answer"),
  },
  {
    part: 6, bright: true,
    say: "Every answer brings its proof. No proof, no answer.",
    find: () => one("dialog.asker[open] .slips li") ?? one("dialog.asker[open] .answer"),
    button: { label: "Nice", press: () => (one(".asker .plain-x") as HTMLElement | null)?.click() },
  },
  {
    part: 6, mood: "happy",
    say: "Whatever needs your yes waits here. Now look around. Tap me if you get lost.",
    find: () => one('.rail a[href="#/review"]'),
    button: { label: "Finish", press: () => undefined },
  },
];

const begin = () => {
  sessionStorage.setItem(AT, "0");
  dispatchEvent(new Event("clausechain:tour"));
};

/** Load the samples if this browser has none, then start from the first step. */
export function startTour() {
  location.hash = "#/contracts/samples";
  begin();
}

const saved = () => {
  const text = sessionStorage.getItem(AT);
  const index = Number(text);
  return text !== null && STEPS[index] ? index : undefined;
};

/** Whether the story can be told: the browser is empty, or it has the sample customer. */
export function useTour(contracts?: number) {
  const [step, setStep] = useState(saved);
  const [able, setAble] = useState(false);
  useEffect(() => {
    const begun = () => setStep(0);
    addEventListener("clausechain:tour", begun);
    return () => removeEventListener("clausechain:tour", begun);
  }, []);
  useEffect(() => {
    if (contracts === undefined) return;
    if (!contracts) { meridian = ""; return setAble(true); }
    api.list().then((items) => {
      meridian = items.find((item) => item.counterparty === CUSTOMER && item.sample_version)?.id ?? "";
      setAble(!!meridian);
    }, () => undefined);
  }, [contracts, step === undefined]);

  const go = (next?: number) => {
    if (next === undefined || !STEPS[next]) sessionStorage.removeItem(AT);
    else sessionStorage.setItem(AT, String(next));
    setStep(next !== undefined && STEPS[next] ? next : undefined);
  };
  return { step, able, go };
}

type Box = { x: number; y: number; w: number; h: number };
type Shown = { kind: "ready" | "waiting" | "away" | "stuck"; text: string };

export function Tour({ index, go }: { index: number; go: (next?: number) => void }) {
  const step = STEPS[index]!;
  const [shown, setShown] = useState<Shown>({ kind: "waiting", text: step.wait ?? "One moment…" });
  const [cheer, setCheer] = useState(false);
  const [host, setHost] = useState<Element>(document.body);
  const target = useRef<Element | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const group = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const spot = useRef<HTMLDivElement>(null);
  const line = useRef<SVGPathElement>(null);
  const knot = useRef<SVGPathElement>(null);
  const tie = useRef<SVGRectElement>(null);
  const place = useRef({ x: innerWidth * 0.6, y: -260, vx: 0, vy: 0, turn: 0, spin: 0, box: undefined as Box | undefined });

  // An open dialog makes the rest of the page inert, so Kadi climbs into it.
  useEffect(() => { if (!root.current?.matches(":popover-open")) root.current?.showPopover?.(); }, [host]);

  function next() {
    setCheer(true);
    setTimeout(() => setCheer(false), 900);
    go(index + 1);
  }

  useEffect(() => {
    let pressed: Element | undefined;
    let found = 0;
    let since = Date.now();
    let lost = 0;
    target.current = null;

    const look = () => {
      const dialog = one("dialog.asker[open]") ?? document.body;
      setHost(dialog);
      if (step.page && !at(step.page)) {
        target.current = null;
        since = Date.now();
        // A step that ends by leaving its page is finished, not lost.
        if (step.done?.()) return next();
        lost ||= Date.now();
        if (Date.now() - lost > 900) setShown({ kind: "away", text: "You went exploring. Shall we carry on?" });
        return;
      }
      lost = 0;
      if (step.part === 2 && meridian && location.hash !== check()) return location.replace(check());
      if (step.done?.()) return next();

      let item = step.find() ?? null;
      if (item instanceof HTMLButtonElement && item.disabled) item = null;
      if (item && !item.getClientRects().length) item = null;
      if (item !== target.current) {
        target.current = item;
        found = Date.now();
        if (item) {
          const { top, bottom, left, right } = item.getBoundingClientRect();
          if (top < 20 || bottom > innerHeight - 20 || left < 0 || right > innerWidth) item.scrollIntoView({ block: "center", inline: "center", behavior: calm() ? "auto" : "smooth" });
        }
      }
      const failed = !!step.wait && !!one("main .error, dialog[open] .error");
      if (item) {
        since = Date.now();
        if (failed) return setShown({ kind: "stuck", text: "The AI is busy right now. Try again, or go on without it." });
        setShown({ kind: "ready", text: typeof step.say === "string" ? step.say : step.say() });
        if (step.self && pressed !== item && Date.now() - found > (pressed ? 900 : 2000)) {
          pressed = item;
          (item as HTMLElement).click();
        }
        return;
      }
      if (failed || Date.now() - since > SLOW) setShown({ kind: "stuck", text: "This is taking too long. Let’s go on, and try this one later." });
      else setShown({ kind: "waiting", text: step.wait ?? "One moment…" });
    };
    const tapped = (event: MouseEvent) => {
      if (!step.done && !step.button && target.current?.contains(event.target as Node)) next();
    };
    look();
    const timer = setInterval(look, 150);
    document.addEventListener("click", tapped, true);
    return () => {
      clearInterval(timer);
      document.removeEventListener("click", tapped, true);
    };
  }, [index]);

  // Everything that moves: Kadi on its string, the knot and the light around the button.
  useEffect(() => {
    let frame = 0;
    let last = performance.now();
    const still = calm();
    const draw = (now: number) => {
      frame = requestAnimationFrame(draw);
      const time = Math.min((now - last) / 1000, 0.032);
      last = now;
      const me = place.current;
      if (!group.current || !body.current) return;
      const w = group.current.offsetWidth;
      const h = group.current.offsetHeight;
      const rect = target.current?.isConnected ? target.current.getBoundingClientRect() : undefined;
      const goal = rect ? beside(rect, w, h) : { x: innerWidth - w - 24, y: 18 };

      if (still) Object.assign(me, goal, { vx: 0, vy: 0, turn: 0 });
      else {
        const push = (goal.x - me.x) * 60 - me.vx * 11;
        me.vx += push * time;
        me.vy += ((goal.y - me.y) * 70 - me.vy * 13) * time;
        me.x += me.vx * time;
        me.y += me.vy * time;
        // A weight on a string leans against the way it is pulled.
        me.spin += (-push * 0.05 - (me.turn - Math.sin(now / 900) * 2.5) * 46 - me.spin * 4.5) * time;
        me.turn = Math.max(-38, Math.min(38, me.turn + me.spin * time));
      }
      group.current.style.translate = `${me.x}px ${me.y}px`;
      body.current.style.rotate = `${me.turn}deg`;

      const size = body.current.offsetWidth;
      const hx = me.x + body.current.offsetLeft + size / 2;
      const hy = me.y + body.current.offsetTop + 3;
      const top = hx - me.vx * 0.05 + me.turn * 1.6;
      line.current?.setAttribute("d", `M${top} -10Q${hx + me.turn * 0.8} ${hy / 2} ${hx} ${hy}`);

      const ring = rect && { x: rect.x - 7, y: rect.y - 7, w: rect.width + 14, h: rect.height + 14 };
      if (!ring || !spot.current) me.box = undefined;
      else {
        const old = me.box ?? ring;
        const ease = still ? 1 : 0.3;
        me.box = { x: old.x + (ring.x - old.x) * ease, y: old.y + (ring.y - old.y) * ease, w: old.w + (ring.w - old.w) * ease, h: old.h + (ring.h - old.h) * ease };
        const { x, y, w: wide, h: high } = me.box;
        Object.assign(spot.current.style, { translate: `${x}px ${y}px`, width: `${wide}px`, height: `${high}px` });
        for (const [name, value] of Object.entries({ x, y, width: wide, height: high })) tie.current?.setAttribute(name, String(value));
        // From the lower link to the nearest edge of the button.
        const fx = hx - Math.sin((me.turn * Math.PI) / 180) * size;
        const fy = hy + body.current.offsetHeight * 0.9;
        const ex = Math.max(x + 8, Math.min(fx, x + wide - 8));
        const ey = fy < y ? y : hy > y + high ? y + high : Math.max(y + 8, Math.min(fy, y + high - 8));
        const sx = ey === y || ey === y + high ? ex : fx < x ? x : x + wide;
        const from = ey === y + high ? hy : fy;
        knot.current?.setAttribute("d", `M${fx} ${from}Q${(fx + sx) / 2} ${Math.max(from, ey) + (ey === y + high ? 0 : 16)} ${sx} ${ey}`);
      }
      const on = !!me.box;
      spot.current?.classList.toggle("on", on);
      tie.current?.classList.toggle("on", on);
      knot.current?.classList.toggle("on", on);
      if (rect) {
        const dx = rect.x + rect.width / 2 - hx;
        const dy = rect.y + rect.height / 2 - hy;
        const far = Math.hypot(dx, dy) || 1;
        body.current.style.setProperty("--look", `${(dx / far) * 2.6}px ${(dy / far) * 3.4}px`);
      } else body.current.style.removeProperty("--look");
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, []);

  const { kind, text } = shown;
  const button =
    kind === "away" ? { label: "Take me back", press: () => { location.hash = step.back?.() ?? "#/contracts"; } }
      : kind === "stuck" ? { label: "Go on", press: () => go(STEPS.findIndex((item) => item.part > step.part) + 1 ? STEPS.findIndex((item) => item.part > step.part) : undefined) }
        : kind === "ready" && step.button ? { label: step.button.label, press: () => { step.button!.press(); if (!step.done) next(); } }
          : undefined;
  const mood: Mood = cheer ? "happy" : kind === "waiting" ? "busy" : kind === "ready" ? step.mood ?? "calm" : "worried";

  return createPortal(
    <div ref={root} popover="manual" className={`tour ${kind} ${step.bright ? "bright" : ""}`}>
      <div ref={spot} className="tour-spot" />
      <svg className="tour-strings" aria-hidden="true">
        <path ref={line} />
        <path ref={knot} className="tour-knot" />
        <rect key={index} ref={tie} className="tour-tie" rx="12" pathLength="1" />
      </svg>
      <div ref={group} className="tour-group">
        <div ref={body} className="tour-body"><Kadi mood={mood} /></div>
        <div className="tour-words">
          <p key={text} role="status">{text}</p>
          <div>
            <span className="tour-dots" role="img" aria-label={`Part ${step.part} of ${PARTS}`}>
              {Array.from({ length: PARTS }, (_, part) => <i key={part} className={part + 1 < step.part ? "past" : part + 1 === step.part ? "now" : undefined} />)}
            </span>
            {index < STEPS.length - 1 && <button className="tour-skip" onClick={() => go()}>Skip the tour</button>}
            {button && <button className="primary" onClick={button.press}>{button.label}</button>}
          </div>
        </div>
      </div>
    </div>,
    host,
  );
}

/** A free place next to the button: to its right in the menu, otherwise below it or above it. */
function beside(rect: DOMRect, w: number, h: number) {
  const gap = 26;
  const inside = (x: number) => Math.max(12, Math.min(x, innerWidth - w - 12));
  const middle = Math.max(12, Math.min(rect.y + rect.height / 2 - h / 2, innerHeight - h - 12));
  if (rect.right < 300 && rect.right + gap + w < innerWidth) return { x: rect.right + gap + 14, y: middle };
  const x = inside(rect.x + rect.width / 2 - w * 0.4);
  if (rect.bottom + gap + h < innerHeight - 8) return { x, y: rect.bottom + gap };
  if (rect.y - gap - h > 4) return { x, y: rect.y - gap - h };
  if (rect.right + gap + w < innerWidth) return { x: rect.right + gap, y: middle };
  if (rect.x - gap - w > 0) return { x: rect.x - gap - w, y: middle };
  return { x: inside(innerWidth), y: innerHeight - h - 12 };
}
