import { DENOMS, denomLabel, localDate, TOLERANCE_CENTS } from "@round/core";
import { closeHistory, dayCloseView, groupClose } from "@round/db/dayclose";
import type { Staff, Venue } from "@round/db/services";
import Link from "next/link";
import { ActionForm } from "@/components/ActionForm";
import { eur } from "@/components/format";

const CHIP = { ok: ["ok", "✓"], warn: ["warn", "Check"], block: ["bad", "To do"] } as const;
const nice = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-IE", { weekday: "long", day: "numeric", month: "long" });
const shift = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/**
 * End of day for one business unit: the checklist, drawer counts by note and coin, the takings, and the
 * manager's sign-off with the lodgement. The back office adds every unit of the business and the last fortnight.
 */
export async function DayCloseView({ venue, staff, date, base, office }: { venue: Venue; staff: Staff; date: string; base: string; office: boolean }) {
  const today = localDate(new Date(), venue.timezone);
  const [v, units, history] = await Promise.all([dayCloseView(venue, date), office ? groupClose(venue, date) : null, office ? closeHistory(venue, 14) : null]);
  const manager = staff.role === "admin", r = v.report, blocks = v.checks.filter((c) => c.status === "block").length;
  const cash = v.checks.find((c) => c.key === "cash"), card = v.checks.find((c) => c.key === "card");
  return (
    <>
      <div className="row wrap" style={{ gap: 8 }}>
        <h2 style={{ fontSize: 20, margin: 0 }}>{nice(date)}</h2>
        <nav className="seg">
          <Link href={`${base}?d=${shift(date, -1)}`}>‹ Day before</Link>
          {date < today && <Link href={`${base}?d=${shift(date, 1)}`}>Day after ›</Link>}
        </nav>
        {v.closed ? <span className="chip ok">Closed{v.close ? ` · ${v.close.closedAt.toLocaleTimeString("en-IE", { hour: "2-digit", minute: "2-digit", timeZone: venue.timezone })}` : ""}</span> : <span className={`chip ${blocks ? "warn" : "ok"}`}>{blocks ? `${blocks} to do before closing` : "Ready to close"}</span>}
      </div>

      {units && units.length > 1 && (
        <section className="panel stack">
          <h3>Every business unit</h3>
          <table><thead><tr><th>Unit</th><th className="r">Sales</th><th className="r">Cash</th><th className="r">Card</th><th className="r">Lodged</th><th /></tr></thead><tbody>
            {units.map((u) => (
              <tr key={u.id}><td>{u.slug === venue.slug ? <b>{u.name}</b> : u.name}</td><td className="r num">{eur(u.salesCents)}</td>
                <td className="r num">{u.closed ? (u.cashVarianceCents ? eur(u.cashVarianceCents) : "✓") : "—"}</td><td className="r num">{u.closed ? (u.cardVarianceCents ? eur(u.cardVarianceCents) : "✓") : "—"}</td>
                <td className="r num">{u.closed ? eur(u.lodgementCents) : "—"}</td>
                <td className="r"><span className={`chip ${u.closed ? "ok" : u.orders ? "warn" : "plain"}`}>{u.closed ? "Closed" : u.orders ? "Open" : "No trade"}</span></td></tr>
            ))}
          </tbody></table>
          <span className="muted small">Each unit closes its own day; managers sign in to that unit to close it.</span>
        </section>
      )}

      <section className="panel stack">
        <h3>Checklist</h3>
        {v.checks.map((c) => (
          <div key={c.key} className="row" style={{ gap: 10, justifyContent: "flex-start", alignItems: "flex-start" }}>
            <span className={`chip ${CHIP[c.status][0]}`} style={{ minWidth: 52, textAlign: "center" }}>{CHIP[c.status][1]}</span>
            <div><b>{c.label}</b><div className="muted small">{c.detail}</div></div>
          </div>
        ))}
      </section>

      <div className="kpis">
        <div className="kpi"><span className="label">Cash expected</span><b className="num">{eur(v.expectedCashCents)}</b></div>
        <div className="kpi"><span className="label">Cash counted</span><b className="num">{eur(v.facts.cash.countedCents)}</b></div>
        {(v.facts.cash.dropsCents ?? 0) > 0 && <div className="kpi"><span className="label">In the safe</span><b className="num">{eur(v.facts.cash.dropsCents ?? 0)}</b></div>}
        <div className="kpi"><span className="label">Card on terminal</span><b className="num">{eur(r.till.cardCents)}</b></div>
        <div className="kpi"><span className="label">App (online)</span><b className="num">{eur(r.app.paidCents)}</b></div>
      </div>

      <section className="panel stack">
        <h3>Drawers</h3>
        {v.lines.length === 0 ? <div className="muted small">No cash yet today.</div> : (
          <div style={{ overflowX: "auto" }}><table><thead><tr><th>Drawer</th><th className="r">Float</th><th className="r">Cash sales</th><th className="r">Out</th><th className="r">Expected</th><th className="r">Counted</th><th className="r">Difference</th></tr></thead><tbody>
            {v.lines.map((l) => (
              <tr key={l.drawer}><td><b>{l.drawer}</b></td><td className="r num">{eur(l.floatCents)}</td><td className="r num">{eur(l.salesCents - l.refundsCents)}</td>
                <td className="r num" title="Paid-outs and safe drops, less pay-ins">{eur(l.paidOutCents + l.dropsCents - l.payInCents)}</td><td className="r num">{eur(l.expectedCents)}</td>
                <td className="r num">{l.countedCents == null ? "—" : eur(l.countedCents)}</td>
                <td className="r">{l.varianceCents == null ? <span className="chip warn">Count it</span> : Math.abs(l.varianceCents) <= TOLERANCE_CENTS ? <span className="chip ok">{l.varianceCents ? eur(l.varianceCents) : "✓"}</span> : <span className="chip bad">{eur(l.varianceCents)}</span>}</td></tr>
            ))}
          </tbody></table></div>
        )}
        {v.events.length > 0 && (
          <details><summary className="small">Cash in and out today ({v.events.length})</summary>
            <table><tbody>{v.events.map(({ e, by }) => <tr key={e.id}><td className="small num">{e.createdAt.toLocaleTimeString("en-IE", { hour: "2-digit", minute: "2-digit", timeZone: venue.timezone })}</td><td>{e.kind === "drop" ? "Safe drop" : e.kind === "pay_in" ? "Pay in" : "Paid out"} · {e.drawer}{e.note ? <div className="muted small">{e.note}</div> : null}</td><td className="small">{by}</td><td className="r num">{e.kind === "pay_in" ? "+" : "−"}{eur(e.cents)}</td></tr>)}</tbody></table>
          </details>
        )}
        {!v.closed && (
          <details open={v.drawers.length === 0}>
            <summary><b>{v.drawers.length ? "Count another drawer or recount" : "Count a drawer"}</b></summary>
            <ActionForm endpoint="/api/staff/close" action="count" reset okText="Counted" className="stack">
              <input type="hidden" name="date" value={date} />
              <div className="two">
                <label className="field">Drawer<select name="drawer" defaultValue={v.lines.find((l) => l.countedCents == null && venue.drawers.includes(l.drawer))?.drawer ?? venue.drawers[0]}>{venue.drawers.map((d) => <option key={d}>{d}</option>)}</select></label>
                <label className="field">Float it started with (€)<input name="float" inputMode="decimal" defaultValue="150.00" /></label>
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(104px, 1fr))", gap: 6 }}>
                {DENOMS.map((d) => <label key={d} className="field small">{denomLabel(d)}<input name={`d${d}`} inputMode="numeric" placeholder="0" /></label>)}
              </div>
              <button className="btn">Save count</button>
              <span className="muted small">Count notes and coins; Complete adds them up. Paid-outs and safe drops are recorded on the Till as they happen.</span>
            </ActionForm>
          </details>
        )}
      </section>

      {v.people.length > 0 && (
        <section className="panel stack">
          <h3>By staff</h3>
          <div style={{ overflowX: "auto" }}><table><thead><tr><th>Who</th><th className="r">Cash</th><th className="r">Card</th><th className="r">Refunds</th><th className="r">Paid out</th><th className="r">Safe drops</th></tr></thead><tbody>
            {v.people.map((p) => <tr key={p.name}><td>{p.name}</td><td className="r num">{eur(p.cashCents)}</td><td className="r num">{eur(p.cardCents)}</td><td className="r num">{p.refundCents ? `−${eur(p.refundCents)}` : "—"}</td><td className="r num">{p.paidOutCents ? eur(p.paidOutCents) : "—"}</td><td className="r num">{p.dropsCents ? eur(p.dropsCents) : "—"}</td></tr>)}
          </tbody></table></div>
          <span className="muted small">A tab counts to whoever settled it. Every sale, refund and cash movement keeps its drawer and staff member.</span>
        </section>
      )}

      {manager && !v.closed && (
        <ActionForm endpoint="/api/staff/close" action="close" className="panel stack" okText="Closed">
          <h3>Sign off the day</h3>
          <input type="hidden" name="date" value={date} />
          <div className="two">
            {!v.facts.card.fromReport && <label className="field">Card terminal end-of-day total (€)<input name="terminal" inputMode="decimal" placeholder={(r.till.cardCents / 100).toFixed(2)} defaultValue={r.till.cardCents ? "" : "0.00"} /></label>}
            <label className="field">Float to keep for tomorrow (€)<input name="nextFloat" inputMode="decimal" defaultValue={(v.drawers.reduce((s, d) => s + d.c.floatCents, 0) / 100).toFixed(2)} /></label>
            <label className="field">Lodgement bag or slip number<input name="bagRef" placeholder="e.g. 004512" /></label>
          </div>
          {cash?.status !== "ok" && <label className="field">Cash difference: why?<input name="cashReason" placeholder={`Needed if more than €${(TOLERANCE_CENTS / 100).toFixed(2)} out`} /></label>}
          {card?.status !== "ok" && <label className="field">Card difference: why?<input name="cardReason" placeholder="e.g. a sale keyed twice on the terminal, refunded" /></label>}
          <label className="field">Note for the books (optional)<input name="note" /></label>
          <button className="btn">Close the day</button>
          <span className="muted small">Lodgement = cash counted plus safe drops, less the float you keep. When the bank feed shows it, it&apos;s ticked here.</span>
        </ActionForm>
      )}
      {!manager && !v.closed && <div className="notice">A manager enters the card terminal total and signs the day off.</div>}

      {v.closed && v.close && (
        <section className="panel stack">
          <h3>Signed off</h3>
          <table><tbody>
            <tr><td>Cash difference</td><td className="r num">{v.close.cashVarianceCents ? eur(v.close.cashVarianceCents) : "None"}{v.close.cashReason ? <div className="muted small">{v.close.cashReason}</div> : null}</td></tr>
            <tr><td>Card difference</td><td className="r num">{v.close.cardVarianceCents ? eur(v.close.cardVarianceCents) : "None"}{v.close.cardReason ? <div className="muted small">{v.close.cardReason}</div> : null}</td></tr>
            <tr><td>Float kept</td><td className="r num">{eur(v.close.nextFloatCents)}</td></tr>
            <tr><td>Lodgement{v.close.bagRef ? ` · bag ${v.close.bagRef}` : ""}</td><td className="r num">{eur(v.close.lodgementCents)} {v.close.lodgementCents > 0 && <span className={`chip ${v.banked ? "ok" : "plain"}`}>{v.banked ? `Banked ${v.banked.date}` : "Not in the bank yet"}</span>}</td></tr>
          </tbody></table>
          {manager && (
            <ActionForm endpoint="/api/staff/close" action="reopen" className="row wrap" okText="Reopened">
              <input type="hidden" name="date" value={date} />
              <input name="reason" placeholder="Why reopen? (kept on record)" style={{ flex: 1, minWidth: 200 }} />
              <button className="btn sm ghost">Reopen</button>
            </ActionForm>
          )}
        </section>
      )}

      <details className="panel">
        <summary><b>Takings in detail</b></summary>
        <table><tbody>
          <tr><td>Till sales ({r.till.sales})</td><td className="r num">{eur(r.till.grossCents)}</td></tr>
          <tr><td>· cash</td><td className="r num">{eur(r.till.cashCents)}</td></tr>
          <tr><td>· card on the terminal</td><td className="r num">{eur(r.till.cardCents)}</td></tr>
          {r.till.roomCents > 0 && <tr><td>· charged to rooms</td><td className="r num">{eur(r.till.roomCents)}</td></tr>}
          <tr><td>App orders ({r.app.orders})</td><td className="r num">{eur(r.app.paidCents)}</td></tr>
          <tr><td>Tips to share (in card payments)</td><td className="r num">{eur(r.app.tipsCents)}</td></tr>
          <tr><td>Refunds ({r.till.refunds})</td><td className="r num">−{eur(r.till.refundedCents)}</td></tr>
          <tr><td>Discounts and comps</td><td className="r num">{eur(r.till.discountCents)}</td></tr>
          <tr><td>VAT 9% / 23% (till)</td><td className="r num">{eur(r.till.vat9Cents)} / {eur(r.till.vat23Cents)}</td></tr>
          {v.spa.bookings > 0 && <tr><td>Spa bookings ({v.spa.bookings}, paid to Trybe)</td><td className="r num">{eur(v.spa.cents)}</td></tr>}
        </tbody></table>
      </details>

      {office && manager && (
        <ActionForm endpoint="/api/staff/close" action="drawers" className="panel stack" okText="Saved">
          <h3>Drawers</h3>
          <input name="list" defaultValue={venue.drawers.join(", ")} placeholder="Bar, Restaurant, Reception" />
          <span className="muted small">One per cash drawer, separated by commas. Each till device picks its drawer once.</span>
          <button className="btn sm ghost" style={{ alignSelf: "flex-start" }}>Save drawers</button>
        </ActionForm>
      )}

      {history && (
        <section className="panel stack">
          <h3>Last 14 days</h3>
          <div className="row wrap" style={{ gap: 4, justifyContent: "flex-start" }}>
            {history.map((h) => <Link key={h.date} href={`${base}?d=${h.date}`} className={`chip ${h.close?.status === "closed" ? (h.close.cashVarianceCents || h.close.cardVarianceCents ? "warn" : "ok") : h.date === today ? "" : "plain"}`}>{new Date(`${h.date}T12:00:00Z`).toLocaleDateString("en-IE", { weekday: "short", day: "numeric" })}{h.close?.status === "closed" ? " ✓" : ""}</Link>)}
          </div>
        </section>
      )}
    </>
  );
}
