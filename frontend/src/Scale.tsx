import type { CSSProperties } from "react";
import type { Finding, Fix } from "./api";
import { duration } from "./Network";

const MONTH_MINUTES = 30 * 24 * 60;

/** The two promises drawn to scale, with the part nobody covers in red. */
const DRAW: Record<string, { yours: (name: string) => string; theirs: (name: string) => string; gap: string }> = {
  uptime: { yours: (name) => `${name} allows`, theirs: (name) => `${name} can be down for`, gap: "a month that you pay for" },
  breach: { yours: (name) => `${name} must know within`, theirs: (name) => `${name} may tell you after`, gap: "too late" },
  payment: { yours: (name) => `${name} pays you after`, theirs: (name) => `You pay ${name} after`, gap: "paid from your own pocket" },
  exit: { yours: (name) => `${name} can leave in`, theirs: (name) => `You are tied to ${name} for`, gap: "still paying your vendor" },
  liability: { yours: (name) => `You could owe ${name}`, theirs: (name) => `${name} would cover`, gap: "not covered by this vendor" },
};

export function Scale({ finding }: { finding: Finding }) {
  const words = DRAW[finding.check];
  const uptime = finding.check === "uptime";
  const size = (value: string | null) => {
    const found = value?.match(/[\d,.]+/)?.[0].replaceAll(",", "");
    if (!found) return null;
    return uptime ? ((100 - Number(found)) / 100) * MONTH_MINUTES : Number(found);
  };
  const yours = size(finding.yours.value);
  const theirs = size(finding.theirs.value);
  if (!words || yours === null || theirs === null) return null;

  const say = (amount: number) => {
    if (uptime) return duration(amount);
    const text = finding.yours.value!;
    const unit = text.replace(/^[^a-z]*/i, "").replace(/s$/, "");
    if (finding.check === "liability") return `${text.match(/^[^\d]*/)![0]}${amount.toLocaleString("en-IN")}`;
    return `${amount} ${unit}${amount === 1 ? "" : "s"}`;
  };
  const most = Math.max(yours, theirs) || 1;
  const less = Math.min(yours, theirs);
  const gap = finding.status === "gap";
  const row = (label: string, amount: number) => (
    <div className="measure">
      <span>{label} <b>{say(amount)}</b></span>
      <div>
        <i style={{ width: `${(Math.min(amount, less) / most) * 100}%` }} />
        {amount > less && <i className={gap ? "red" : undefined} style={{ width: `${((amount - less) / most) * 100}%` }} />}
      </div>
    </div>
  );
  return (
    <div className={`scale ${finding.status}`} style={{ "--less": `${(less / most) * 100}%` } as CSSProperties}>
      {row(words.yours(finding.yours.company), yours)}
      {row(words.theirs(finding.theirs.company), theirs)}
      {gap && <p><b>{say(Math.round((most - less) * 100) / 100)}</b> {words.gap}</p>}
    </div>
  );
}

/** How far the gaps have got, from found to agreed. The next thing to do is lit. */
export function Flow({ gaps, fixes }: { gaps: number; fixes: Fix[] }) {
  const count = (...states: Fix["state"][]) => fixes.filter((fix) => states.includes(fix.state)).length;
  const stages = [
    { name: "New wording", done: fixes.length },
    { name: "You approve", done: count("approved", "sent", "agreed") },
    { name: "You email", done: count("sent", "agreed") },
    { name: "They agree", done: count("agreed") },
  ];
  const next = stages.findIndex((stage) => stage.done < gaps);
  return (
    <ol className="flow" aria-label="Progress of the fixes">
      {stages.map((stage, index) => (
        <li key={stage.name} className={stage.done >= gaps ? "done" : index === next ? "next" : undefined}>
          <div><i style={{ width: `${Math.min(100, (stage.done / gaps) * 100)}%` }} /></div>
          <b>{stage.name}</b>
          <span>{stage.done} of {gaps}</span>
        </li>
      ))}
    </ol>
  );
}
