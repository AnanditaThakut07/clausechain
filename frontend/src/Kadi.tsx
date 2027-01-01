export type Mood = "calm" | "happy" | "busy" | "worried";

/** The two links of the logo, awake. "Kadi" is Hindi for a link in a chain. */
export function Kadi({ mood = "calm" }: { mood?: Mood }) {
  return (
    <svg className={`kadi ${mood}`} viewBox="0 0 80 116" aria-hidden="true">
      <g className="kadi-tail">
        <rect x="23" y="57" width="34" height="50" rx="17" fill="none" stroke="#ff6168" strokeWidth="10" />
      </g>
      <rect x="13" y="7" width="54" height="64" rx="27" fill="#17212b" stroke="#fff" strokeWidth="11" />
      <g className="kadi-tail">
        <path d="M23 78v-4a17 17 0 0 1 9-15" fill="none" stroke="#ff6168" strokeWidth="10" strokeLinecap="round" />
      </g>
      <g className="kadi-eyes">
        <ellipse cx="32" cy="36" rx="6.4" ry="8" fill="#fff" />
        <ellipse cx="48" cy="36" rx="6.4" ry="8" fill="#fff" />
        <g className="kadi-pupils">
          <circle cx="32" cy="37" r="3.5" fill="#17212b" />
          <circle cx="48" cy="37" r="3.5" fill="#17212b" />
        </g>
      </g>
      <path className="kadi-smile" d="M26 38q6-9 12 0M42 38q6-9 12 0" fill="none" stroke="#fff" strokeWidth="3.6" strokeLinecap="round" />
      <path className="kadi-mouth" d={mood === "worried" ? "M35 54q5-5 10 0" : "M35 51q5 5 10 0"} fill="none" stroke="#fff" strokeWidth="2.8" strokeLinecap="round" />
    </svg>
  );
}
