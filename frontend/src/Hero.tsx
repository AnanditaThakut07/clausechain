import { useEffect, useState, type ReactNode } from "react";
import { Stage, type StageLink } from "./Stage";

const CUSTOMERS = [
  { id: "a", name: "Meridian Retail", uptime: "99.9%", limit: 43, credit: 100_000 },
  { id: "b", name: "Kavya Foods", uptime: "99.9%", limit: 43, credit: 60_000 },
  { id: "c", name: "Lumen Clinics", uptime: "99.7%", limit: 130, credit: 40_000 },
];
const LENGTH = 200; // minutes, still inside what the vendor allows itself

/** The first thing people see: one vendor outage breaking three promises, on a loop. */
export function Hero({ children }: { children: ReactNode }) {
  const [minutes, setMinutes] = useState(0);
  useEffect(() => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setMinutes(LENGTH);
      return;
    }
    const began = performance.now();
    const timer = setInterval(() => {
      // Two calm seconds, a six-second outage, three seconds to take it in.
      const moment = ((performance.now() - began) / 1000) % 11;
      setMinutes(Math.round(Math.min(Math.max((moment - 2) / 6, 0), 1) * LENGTH));
    }, 50);
    return () => clearInterval(timer);
  }, []);

  const broken = CUSTOMERS.filter((customer) => minutes > customer.limit);
  const owed = broken.reduce((sum, customer) => sum + customer.credit, 0);
  const links: StageLink[] = CUSTOMERS.map((customer) => ({
    id: customer.id, vendor: "v", customer: customer.id, state: "holds", broken: broken.includes(customer),
  }));

  return (
    <div className="hero">
      <div className="pitch">
        <h1>Before you promise it, <em>check you can keep it.</em></h1>
        <div>
          <p>
            You promise customers what your vendors never promised you. ClauseChain reads both contracts and shows
            what breaks, what it costs and the exact words that prove it.
          </p>
          <div className="actions">{children}</div>
        </div>
      </div>
      <div className="stage-wrap">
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
        <div className="hero-tally" aria-hidden="true">
          <p className={owed ? "hit" : undefined}><strong key={owed}>₹{owed.toLocaleString("en-IN")}</strong> you owe</p>
          <p><strong>₹0</strong> you can claim</p>
        </div>
      </div>
      <p className="muted">
        Example with fictional companies. One outage of {LENGTH} minutes breaks three customer promises and costs
        ₹2,00,000, while the vendor is still within its own 99.5%.
      </p>
    </div>
  );
}
