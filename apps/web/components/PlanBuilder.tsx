"use client";

import { useMemo, useState } from "react";

type Mod = { key: string; name: string; priceCents: number; about: string; kinds?: string[] };
const KINDS = [["bar", "Bar or pub"], ["restaurant", "Restaurant"], ["hotel", "Hotel"], ["cafe", "Café"]] as const;
const eur = (c: number) => (c / 100).toLocaleString("en-IE", { style: "currency", currency: "EUR" });

/** Pick a venue type, modules and number of venues; see the monthly price live; start the free trial with that plan. Prices come from the server (core/plans.ts). */
export function PlanBuilder({ essentials, modules, discounts, vatRate, initial, appFeePct, trialDays }: {
  essentials: { name: string; priceCents: number; about: string };
  modules: Mod[];
  discounts: { from: number; pct: number }[];
  vatRate: number;
  initial: string[];
  appFeePct: number;
  trialDays: number;
}) {
  const [kind, setKind] = useState<string>("bar");
  const [picked, setPicked] = useState<string[]>(initial);
  const [venues, setVenues] = useState(1);
  const avail = modules.filter((m) => !m.kinds || m.kinds.includes(kind));
  const chosen = picked.filter((k) => avail.some((m) => m.key === k));
  const q = useMemo(() => {
    const per = essentials.priceCents + chosen.reduce((t, k) => t + (modules.find((m) => m.key === k)?.priceCents ?? 0), 0);
    const pct = discounts.find((d) => venues >= d.from)?.pct ?? 0;
    const list = per * venues, disc = Math.floor((list * pct) / 100), ex = list - disc, vat = Math.floor((ex * vatRate + 50) / 100);
    return { per, pct, disc, ex, vat, inc: ex + vat };
  }, [chosen, venues, essentials.priceCents, modules, discounts, vatRate]);
  const toggle = (k: string) => setPicked((p) => (p.includes(k) ? p.filter((x) => x !== k) : [...p, k]));
  const start = `/start?kind=${kind}&modules=${chosen.join(",")}&venues=${venues}`;
  return (
    <div className="stack" style={{ gap: 16 }}>
      <section className="panel stack">
        <h3>1. Your venue</h3>
        <div className="row wrap" style={{ gap: 6, justifyContent: "flex-start" }} role="group" aria-label="Kind of venue">
          {KINDS.map(([k, l]) => <button key={k} type="button" className={`btn sm ${kind === k ? "" : "ghost"}`} aria-pressed={kind === k} onClick={() => setKind(k)}>{l}</button>)}
        </div>
        <label className="field" style={{ maxWidth: 220 }}>How many venues?<input type="number" min={1} max={500} value={venues} onChange={(e) => setVenues(Math.max(1, Math.min(500, Math.floor(Number(e.target.value) || 1))))} /></label>
        <span className="muted small">{discounts.slice().reverse().map((d) => `${d.pct}% off from ${d.from} venues`).join(" · ")}</span>
      </section>
      <section className="panel stack">
        <h3>2. What you need</h3>
        <div className="card stack" style={{ padding: 12, gap: 2 }}>
          <div className="row" style={{ justifyContent: "space-between" }}><b>{essentials.name} · always included</b><b className="num">{eur(essentials.priceCents)}</b></div>
          <span className="muted small">{essentials.about}</span>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(260px,1fr))", gap: 10 }}>
          {avail.map((m) => {
            const on = chosen.includes(m.key);
            return (
              <label key={m.key} className="card stack" style={{ padding: 12, gap: 2, cursor: "pointer", borderColor: on ? "var(--acc)" : undefined, borderWidth: on ? 2 : 1 }}>
                <span className="row" style={{ justifyContent: "space-between", gap: 8 }}><span><input type="checkbox" checked={on} onChange={() => toggle(m.key)} /> <b>{m.name}</b></span><b className="num">+{eur(m.priceCents)}</b></span>
                <span className="muted small">{m.about}</span>
              </label>
            );
          })}
        </div>
      </section>
      <section className="panel stack" style={{ position: "sticky", bottom: 8, boxShadow: "0 6px 24px rgba(0,0,0,.12)" }} aria-live="polite">
        <div className="row wrap" style={{ justifyContent: "space-between", gap: 12 }}>
          <div className="stack" style={{ gap: 2 }}>
            <span className="label">Your price</span>
            <b className="num" style={{ fontSize: 28 }}>{eur(q.ex)} <span className="muted small">a month + VAT</span></b>
            <span className="muted small">{venues > 1 ? `${eur(q.per)} per venue × ${venues}${q.pct ? `, less ${q.pct}% (${eur(q.disc)})` : ""} · ` : ""}{eur(q.inc)} including {vatRate}% VAT · plus {appFeePct}% of guest app payments</span>
          </div>
          <a className="btn" href={start}>Start {trialDays}-day free trial</a>
        </div>
        <span className="muted small">No card needed to start. Your venue opens in test mode; you go live when you&apos;re ready, and billing starts after the trial. Cancel any time.</span>
      </section>
    </div>
  );
}
