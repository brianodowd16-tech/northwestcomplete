import { CHANNELS, GOALS, GOAL_CAPS, MAX_WEEKLY_SHIFT, PARTNER_STAGES, PARTNER_TYPES, COMMISSION_BPS, type AdChannel, type Goal, type PartnerType } from "@round/core";
import { marketingHub } from "@round/db/marketing";
import { ActionButton } from "@/components/ActionButton";
import { ActionForm } from "@/components/ActionForm";
import { StaffNav } from "@/components/StaffNav";
import { VenueTheme } from "@/components/VenueTheme";
import { requireStaffFor } from "@/lib/server";

export const dynamic = "force-dynamic";

const eur = (c: number) => (c / 100).toLocaleString("en-IE", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });
const x = (v: number | null) => (v === null ? "—" : `${v.toFixed(2)}×`);
const monday = () => { const d = new Date(); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7) - 7); return d.toISOString().slice(0, 10); };

/** Marketing hub: budget, split by channel and goal, weekly ROAS, the automatic rebalance, partners and the change log. Managers only. */
export default async function Marketing({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { staff, venue } = await requireStaffFor(slug, { admin: true });
  const h = await marketingHub(venue);
  const api = `/api/office/${slug}/marketing`;
  const ch = Object.keys(CHANNELS) as AdChannel[], go = Object.keys(GOALS) as Goal[];
  return (
    <div className="page stack" style={{ maxWidth: 1000 }}>
      <VenueTheme color={venue.brandColor} />
      <div>
        <div className="label">{venue.name}</div>
        <StaffNav setup={venue.status === "setup"} slug={slug} current="marketing" admin={staff.role === "admin"} />
        <h1 style={{ fontSize: 26 }}>Marketing hub</h1>
        <p className="muted small" style={{ margin: 0 }}>Plan and track ad spend across every channel and partner, judged by return on ad spend (ROAS) weekly and monthly. Target: {h.plan.targetMultiple}× in {h.plan.targetYear}. Ad accounts stay {venue.name}&apos;s own; Complete never spends money.</p>
      </div>

      <section className="kpis">
        <div className="panel kpi"><b className="num">{eur(h.plan.budgetCents)}</b><span>Monthly budget</span></div>
        <div className="panel kpi"><b className="num">{x(h.results.week.roas)}</b><span>ROAS {h.results.lastWeek ? `week of ${h.results.lastWeek}` : "this week"}</span></div>
        <div className="panel kpi"><b className="num">{x(h.results.month.roas)}</b><span>ROAS last 4 weeks</span></div>
        <div className="panel kpi"><b className="num">{eur(h.results.month.spend)}</b><span>Spend, last 4 weeks</span></div>
      </section>

      <ActionForm endpoint={api} action="budget" className="panel row wrap" okText="Saved">
        <label className="field" style={{ flex: 1 }}>Monthly ad budget (€)<input name="budget" inputMode="decimal" defaultValue={h.plan.budgetCents / 100} required /></label>
        <button className="btn sm" style={{ alignSelf: "flex-end" }}>Save budget</button>
      </ActionForm>

      <section className="panel stack">
        <h3>By channel</h3>
        <div style={{ overflowX: "auto" }}><table><thead><tr><th>AdChannel</th><th className="r">Share</th><th className="r">Per month</th><th className="r">ROAS week</th><th className="r">ROAS 4 weeks</th></tr></thead><tbody>
          {ch.map((c) => <tr key={c}><td>{CHANNELS[c]}</td><td className="r num">{(h.plan.channels as Record<string, number>)[c]}%</td><td className="r num">{eur(h.byChannel[c])}</td><td className="r num">{x(h.results.byChannel[c].week.roas)}</td><td className="r num">{x(h.results.byChannel[c].month.roas)}</td></tr>)}
        </tbody></table></div>
        <details><summary className="small">Change the channel split</summary>
          <ActionForm endpoint={api} action="split" className="stack" okText="Saved">
            <input type="hidden" name="kind" value="channels" />
            <div className="row wrap" style={{ gap: 6 }}>{ch.map((c) => <label key={c} className="field" style={{ width: 120 }}>{CHANNELS[c].split(" (")[0]} %<input name={`c_${c}`} inputMode="numeric" defaultValue={(h.plan.channels as Record<string, number>)[c]} /></label>)}</div>
            <button className="btn sm" style={{ alignSelf: "flex-start" }}>Save split (must add to 100)</button>
          </ActionForm>
        </details>
      </section>

      <section className="panel stack">
        <h3>By goal</h3>
        <table><tbody>{go.map((g) => <tr key={g}><td>{GOALS[g]}{GOAL_CAPS[g] ? <span className="muted small"> · capped at {GOAL_CAPS[g]}%</span> : null}</td><td className="r num">{(h.plan.goals as Record<string, number>)[g]}%</td><td className="r num">{eur(h.byGoal[g])}</td></tr>)}</tbody></table>
        <details><summary className="small">Change the goal split</summary>
          <ActionForm endpoint={api} action="split" className="stack" okText="Saved">
            <input type="hidden" name="kind" value="goals" />
            <div className="row wrap" style={{ gap: 6 }}>{go.map((g) => <label key={g} className="field" style={{ width: 120 }}>{GOALS[g]} %<input name={`g_${g}`} inputMode="numeric" defaultValue={(h.plan.goals as Record<string, number>)[g]} /></label>)}</div>
            <button className="btn sm" style={{ alignSelf: "flex-start" }}>Save split (must add to 100)</button>
          </ActionForm>
        </details>
      </section>

      <section className="panel stack">
        <div className="row wrap" style={{ gap: 8 }}><h3>Weekly rebalance</h3><span className={`chip ${h.plan.autoRebalance ? "ok" : "plain"}`}>{h.plan.autoRebalance ? "On" : "Off"}</span></div>
        <p className="small" style={{ margin: 0 }}>Every Monday, up to {MAX_WEEKLY_SHIFT} points of the channel split move from the lowest-ROAS channel to the highest, only when the best is clearly ahead (20% better). Bigger changes are made here by a manager. Every move is logged.</p>
        <div className="row wrap" style={{ gap: 6, justifyContent: "flex-start" }}>
          <ActionButton url={api} body={{ action: "rebalance" }} label="Run the rebalance now" />
          <ActionButton url={api} body={{ action: "auto", on: !h.plan.autoRebalance }} label={h.plan.autoRebalance ? "Turn weekly rebalance off" : "Turn weekly rebalance on"} ghost />
        </div>
      </section>

      <ActionForm endpoint={api} action="spend" className="panel stack" okText="Saved" reset>
        <h3>Enter a week&apos;s spend and bookings</h3>
        <span className="muted small">Until the ad accounts are connected, enter each channel&apos;s spend and the revenue it booked (from partner codes, campaign codes and booking sources in Mews and Trybe).</span>
        <div className="row wrap" style={{ gap: 6 }}>
          <label className="field">Week starting (Monday)<input name="weekStart" type="date" defaultValue={monday()} required /></label>
          <label className="field">AdChannel<select name="channel">{ch.map((c) => <option key={c} value={c}>{CHANNELS[c].split(" (")[0]}</option>)}</select></label>
          <label className="field">Spent (€)<input name="spend" inputMode="decimal" required /></label>
          <label className="field">Revenue booked (€)<input name="revenue" inputMode="decimal" required /></label>
        </div>
        <button className="btn sm" style={{ alignSelf: "flex-start" }}>Save week</button>
      </ActionForm>

      <section className="panel stack">
        <h3>Partners</h3>
        <span className="muted small">Commission {COMMISSION_BPS.buyout / 100}% on whole-estate buyouts and wedding blocks, {COMMISSION_BPS.standard / 100}% otherwise, on completed stays. Each partner&apos;s code goes on their bookings in Mews, Trybe and vouchers.</span>
        {h.partners.length === 0 ? <div className="empty">No partners yet.</div> : <table><tbody>{h.partners.map((p) => (
          <tr key={p.id}><td><b>{p.name}</b><div className="muted small">{PARTNER_TYPES[p.type as PartnerType] ?? p.type} · code {p.code}</div></td>
            <td className="r"><ActionForm endpoint={api} action="stage" className="row" okText="Saved"><input type="hidden" name="id" value={p.id} /><select name="stage" defaultValue={p.stage} aria-label={`Stage for ${p.name}`}>{PARTNER_STAGES.map((s) => <option key={s} value={s}>{s[0].toUpperCase() + s.slice(1)}</option>)}</select><button className="btn sm ghost">Save</button></ActionForm></td></tr>
        ))}</tbody></table>}
        <ActionForm endpoint={api} action="partner" className="row wrap" okText="Added" reset>
          <input name="name" placeholder="Partner name" required maxLength={80} aria-label="Partner name" />
          <select name="type" aria-label="Partner type">{(Object.keys(PARTNER_TYPES) as PartnerType[]).map((k) => <option key={k} value={k}>{PARTNER_TYPES[k]}</option>)}</select>
          <button className="btn sm">Add partner</button>
        </ActionForm>
      </section>

      <section className="panel stack">
        <h3>Changes</h3>
        {h.log.length === 0 ? <div className="empty">Nothing yet.</div> : <table><tbody>{h.log.map((l) => <tr key={l.id}><td className="small muted" style={{ whiteSpace: "nowrap" }}>{l.createdAt.toLocaleString("en-IE", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</td><td className="small">{l.text}</td></tr>)}</tbody></table>}
      </section>
    </div>
  );
}
