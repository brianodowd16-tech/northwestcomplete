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
        <div className="kpi"><span className="label">Card on terminal</span><b className="num">{eur(r.till.cardCents)}</b></div>
        <div className="kpi"><span className="label">App (online)</span><b className="num">{eur(r.app.paidCents)}</b></div>
      </div>

      <section className="panel stack">
        <h3>Drawers ({v.drawers.length})</h3>
        {v.drawers.length > 0 && <table><tbody>{v.drawers.map(({ c, by }) => <tr key={c.id}><td><b>{c.drawer}</b><div className="muted small">{by ?? "—"} · float {eur(c.floatCents)}{c.paidOutCents ? ` · paid out ${eur(c.paidOutCents)} (${c.paidOutNote})` : ""}</div></td><td className="r num">{eur(c.countedCents)}</td></tr>)}</tbody></table>}
        {!v.closed && (
          <details open={v.drawers.length === 0}>
            <summary><b>{v.drawers.length ? "Count another drawer or recount" : "Count a drawer"}</b></summary>
            <ActionForm endpoint="/api/staff/close" action="count" reset okText="Counted" className="stack">
              <input type="hidden" name="date" value={date} />
              <div className="two">
                <label className="field">Drawer<input name="drawer" list="drawers" defaultValue={v.drawers[0]?.c.drawer ?? "Bar"} /></label>
                <label className="field">Float it started with (€)<input name="float" inputMode="decimal" defaultValue="150.00" /></label>
              </div>
              <datalist id="drawers"><option value="Bar" /><option value="Restaurant" /><option value="Reception" /><option value="Spa" /><option value="Shop" /></datalist>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(104px, 1fr))", gap: 6 }}>
                {DENOMS.map((d) => <label key={d} className="field small">{denomLabel(d)}<input name={`d${d}`} inputMode="numeric" placeholder="0" /></label>)}
              </div>
              <div className="two">
                <label className="field">Paid out of the drawer (€)<input name="paidOut" inputMode="decimal" placeholder="0.00" /></label>
                <label className="field">What for<input name="paidOutNote" placeholder="e.g. milk from the shop (receipt in the drawer)" /></label>
              </div>
              <button className="btn">Save count</button>
              <span className="muted small">Count notes and coins; Complete adds them up. Recounting a drawer replaces its count.</span>
            </ActionForm>
          </details>
        )}
      </section>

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
          <span className="muted small">Lodgement = cash counted less the float you keep. When the bank feed shows it, it&apos;s ticked here.</span>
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
        {r.byStaff.length > 0 && <><h3>By staff</h3><table><tbody>{r.byStaff.map((x) => <tr key={x.name}><td>{x.name}</td><td className="r num">{x.sales}</td><td className="r num">{eur(x.cents)}</td></tr>)}</tbody></table></>}
      </details>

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
