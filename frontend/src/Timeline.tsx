import { useEffect, useRef, useState, type CSSProperties } from "react";
import { api, type Contract, type RenewalChoice, type Timeline as Data, type TimelineEvent } from "./api";

const DAY = 86_400_000;
const at = (date: string) => Date.parse(`${date}T00:00:00Z`);
const format = (options: Intl.DateTimeFormatOptions) => {
  const formatter = new Intl.DateTimeFormat("en-IN", { ...options, timeZone: "UTC" });
  return (time: number) => formatter.format(time);
};
const full = format({ day: "numeric", month: "long", year: "numeric" });
const short = format({ day: "numeric", month: "short" });
const month = format({ month: "short" });
const year = format({ year: "numeric" });

function wait(days: number): string {
  if (days === 0) return "Today";
  if (days === 1) return "Tomorrow";
  return `In ${days} days`;
}

export function Timeline() {
  const [data, setData] = useState<Data>();
  const [contracts, setContracts] = useState<Contract[]>([]);
  const [selected, setSelected] = useState<TimelineEvent>();
  const [error, setError] = useState("");

  useEffect(() => {
    Promise.all([api.timeline(), api.list()]).then(
      ([timeline, items]) => {
        setData(timeline);
        setContracts(items);
        const next = timeline.events.filter((event) => event.date >= timeline.today);
        setSelected(next.find((event) => event.kind === "notice") ?? next[0]);
      },
      (reason: Error) => setError(reason.message),
    );
  }, []);

  async function choose(event: TimelineEvent, choice: RenewalChoice) {
    setError("");
    try {
      await api.chooseRenewal(event, choice);
      const timeline = await api.timeline();
      setData(timeline);
      setSelected(timeline.events.find((e) => e.document_id === event.document_id && e.kind === event.kind));
    } catch (reason) {
      setError((reason as Error).message);
    }
  }

  const unread = contracts.filter((item) => !item.read_by).length;

  return (
    <section className="page">
      {error && <p className="error" role="alert">{error}</p>}
      {!data && !error && <p className="muted">Loading your dates…</p>}
      {data && !data.events.length && (
        <p className="muted">
          No dates yet. <a href="#/contracts">Add a contract</a> and its deadlines will appear here.
        </p>
      )}
      {data && !!data.events.length && (
        <>
          {selected && <Focus event={selected} today={data.today} onChoose={choose} />}
          <Chart data={data} contracts={contracts} selected={selected} onSelect={setSelected} />
          <p className="legend">
            <span className="dot-red">Last day to act</span>
            <span className="dot-white">Starts, ends or renews</span>
            <a href={api.calendarUrl} download>Add these dates to my calendar</a>
          </p>
          {!!unread && (
            <p className="muted">
              {unread} {unread === 1 ? "contract is" : "contracts are"} not read yet.{" "}
              <a href="#/contracts">Open Contracts</a> to finish reading.
            </p>
          )}
          <Upcoming data={data} selected={selected} onSelect={setSelected} />
        </>
      )}
    </section>
  );
}

interface FocusProps {
  event: TimelineEvent;
  today: string;
  onChoose: (event: TimelineEvent, choice: RenewalChoice) => void;
}

function Focus({ event, today, onChoose }: FocusProps) {
  const days = Math.round((at(event.date) - at(today)) / DAY);
  return (
    <div className="focus" aria-live="polite">
      <p className={(event.kind === "notice" || event.kind === "claim") && days >= 0 && !event.choice ? "count urgent" : "count"}>
        {days >= 0 ? wait(days) : `${-days} days ago`}
      </p>
      <div>
        <h2>{event.title}</h2>
        <p>{full(at(event.date))}. {event.why}</p>
        <p>
          <a href={`#/contracts/${event.document_id}/${event.term}`}>See the words in the contract</a>
        </p>
        {event.claim_id && <div className="actions decide"><a className="button primary" href={`#/claim/${event.document_id}/${event.claim_id}`}>Open the claim</a></div>}
        {event.kind === "notice" && days >= 0 && (
          <div className="actions decide">
            {event.choice ? (
              <>
                <strong>{event.choice === "renew" ? "You chose to let it renew." : "You sent the notice."}</strong>
                <button onClick={() => onChoose(event, null)}>Change</button>
              </>
            ) : (
              <>
                <button className="primary" onClick={() => onChoose(event, "notice_sent")}>I sent the notice</button>
                <button onClick={() => onChoose(event, "renew")}>Let it renew</button>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

interface ChartProps {
  data: Data;
  contracts: Contract[];
  selected?: TimelineEvent;
  onSelect: (event: TimelineEvent) => void;
}

function Chart({ data, contracts, selected, onSelect }: ChartProps) {
  const today = at(data.today);
  const times = data.events.map((event) => at(event.date));
  // Old and far-off dates are cut off so that the next year stays readable.
  const from = new Date(Math.max(Math.min(today - 60 * DAY, ...times), today - 365 * DAY));
  const to = new Date(Math.min(Math.max(today + 180 * DAY, ...times), today + 3 * 365 * DAY));
  const first = Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), 1);
  const last = Date.UTC(to.getUTCFullYear(), to.getUTCMonth() + 2, 1);
  const place = (time: number) =>
    `${(Math.min(Math.max((time - first) / (last - first), 0), 1) * 100).toFixed(2)}%`;

  const months: number[] = [];
  for (let time = first; time < last; ) {
    months.push(time);
    const date = new Date(time);
    time = Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1);
  }
  const step = Math.ceil(months.length / 14);

  // On small screens the chart scrolls sideways, so bring today into view first.
  const wrap = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const line = wrap.current?.querySelector(".today");
    if (!wrap.current || !line) return;
    const offset = line.getBoundingClientRect().left - wrap.current.getBoundingClientRect().left;
    wrap.current.scrollLeft += offset - wrap.current.clientWidth / 2;
  }, []);

  return (
    <div className="chart-wrap" ref={wrap}>
      <div className="chart">
        <div className="axis" aria-hidden="true">
          {months.map((time, index) => (
            <span key={time} style={{ left: place(time) }}>
              {index % step === 0 && (
                <>{month(time)}{(index === 0 || new Date(time).getUTCMonth() < step) && <b> {year(time)}</b>}</>
              )}
            </span>
          ))}
          <i className="today" style={{ left: place(today) }}><em>Today</em></i>
        </div>
        {contracts.map((contract) => {
          const events = data.events.filter((event) => event.document_id === contract.id);
          if (!events.length) return null;
          const begin = events.find((event) => event.kind === "start");
          const finish = events.find((event) => event.kind === "end" || event.kind === "renewal");
          const left = begin ? place(at(begin.date)) : "0%";
          const right = finish ? place(at(finish.date)) : "100%";
          return (
            <div className="lane" key={contract.id}>
              <strong>{contract.counterparty}</strong>
              <div className="track">
                <i className="bar" style={{ "--from": left, "--to": right } as CSSProperties} />
                {events
                  .filter((event) => at(event.date) >= first && at(event.date) < last)
                  .map((event) => (
                    <button
                      key={`${event.kind} ${event.claim_id}`}
                      className={`knot ${event.kind}`}
                      style={{ left: place(at(event.date)) }}
                      aria-pressed={event === selected}
                      aria-label={`${event.title}, ${full(at(event.date))}`}
                      onClick={() => onSelect(event)}
                    >
                      <span>{short(at(event.date))}</span>
                    </button>
                  ))}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function Upcoming({ data, selected, onSelect }: Omit<ChartProps, "contracts">) {
  const coming = data.events.filter((event) => event.date >= data.today);
  if (!coming.length) return null;
  return (
    <div className="dates">
      <ul className="upcoming">
        {coming.map((event) => (
          <li key={`${event.document_id} ${event.kind} ${event.claim_id}`}>
            <button aria-pressed={event === selected} onClick={() => onSelect(event)}>
              <span className="when">{full(at(event.date))}</span>
              <strong className={(event.kind === "notice" || event.kind === "claim") && !event.choice ? "urgent" : undefined}>
                {event.title}
              </strong>
              <span className="muted">
                {event.choice === "renew" && "Renewing. "}
                {event.choice === "notice_sent" && "Notice sent. "}
                {wait(Math.round((at(event.date) - at(data.today)) / DAY))}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
