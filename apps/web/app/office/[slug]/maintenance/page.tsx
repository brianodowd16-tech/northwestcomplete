import { EVERY, localDate } from "@round/core";
import { fixReport, locations, plans, tasks } from "@round/db/maintenance";
import QRCode from "qrcode";
import { ActionButton } from "@/components/ActionButton";
import { ActionForm } from "@/components/ActionForm";
import { FixCard } from "@/components/FixCard";
import { StaffNav } from "@/components/StaffNav";
import { VenueTheme } from "@/components/VenueTheme";
import { appUrl, requireStaffFor } from "@/lib/server";

export const dynamic = "force-dynamic";

/** Maintenance for the manager: what's open (Fix), the schedule (Plan), what keeps breaking (Track) and the record (Comply). */
export default async function Maintenance({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { staff, venue } = await requireStaffFor(slug, { admin: true });
  const [open, done, ps, locs, stats] = await Promise.all([tasks(venue), tasks(venue, { done: true }), plans(venue), locations(venue), fixReport(venue)]);
  const today = localDate(new Date(), venue.timezone);
  const proof = new Set(ps.filter((p) => p.plan.proof).map((p) => p.plan.id));
  const qrs = await Promise.all(locs.map(async (l) => ({ ...l, url: `${appUrl()}/fix/${venue.slug}/${l.code}`, svg: await QRCode.toString(`${appUrl()}/fix/${venue.slug}/${l.code}`, { type: "svg", margin: 1, errorCorrectionLevel: "M" }) })));
  return (
    <div className="page stack" style={{ maxWidth: 1000 }}>
      <VenueTheme color={venue.brandColor} />
      <div>
        <div className="label">{venue.name}</div>
        <StaffNav setup={venue.status === "setup"} slug={slug} current="maintenance" admin={staff.role === "admin"} />
        <h1 style={{ fontSize: 26 }}>Maintenance</h1>
      </div>

      <div className="kpis">
        <div className="kpi"><span className="label">Open</span><b className="num">{stats.open}</b></div>
        <div className="kpi"><span className="label">Urgent</span><b className="num">{stats.urgent}</b></div>
        <div className="kpi"><span className="label">Planned, overdue</span><b className="num">{stats.overdue}</b></div>
        <div className="kpi"><span className="label">Average time to fix (90 days)</span><b className="num">{stats.avgHoursToFix == null ? "–" : stats.avgHoursToFix < 48 ? `${stats.avgHoursToFix} h` : `${Math.round(stats.avgHoursToFix / 24)} days`}</b></div>
      </div>
      {stats.repeat.length > 0 && <div className="notice">Keeps breaking (3 or more faults in 90 days): {stats.repeat.map((r) => `${r.location} (${r.count})`).join(", ")}. Worth a proper repair or replacement?</div>}

      <section className="stack" style={{ gap: 8 }}>
        <div className="row"><h3>Open tasks</h3><a className="btn sm ghost" href={`/staff/${slug}/fix`}>Report a problem</a></div>
        {open.length === 0 ? <div className="empty">Nothing open.</div> : open.map((r) => <FixCard key={r.task.id} r={r} today={today} manager proof={!!r.task.planId && proof.has(r.task.planId)} />)}
      </section>

      <section className="panel stack">
        <h3>Planned maintenance</h3>
        {ps.length === 0 && (
          <div className="row wrap" style={{ justifyContent: "flex-start", gap: 8 }}>
            <span className="muted small">Beer lines, fire alarm, gas and electrical checks, extractor, pest control, legionella…</span>
            <ActionButton url="/api/staff/fix" body={{ action: "plan-starter" }} label="Add the starter list" />
          </div>
        )}
        {ps.length > 0 && <table><thead><tr><th>Job</th><th>How often</th><th>Last done</th><th>Next due</th><th /></tr></thead><tbody>
          {ps.map((p) => (
            <tr key={p.plan.id}><td>{p.plan.title}{p.location ? <div className="muted small">{p.location}</div> : null}{p.plan.proof && <div className="muted small">Proof needed{p.plan.contractor ? ` · ${p.plan.contractor}` : ""}</div>}</td>
              <td className="small">{EVERY[p.plan.every]}</td><td className="small num">{p.lastDone ? p.lastDone.toLocaleDateString("en-IE") : "–"}</td>
              <td><span className={`chip ${p.nextDue < today ? "bad" : p.nextDue <= today ? "warn" : ""}`}>{p.nextDue}</span></td>
              <td className="r"><ActionButton url="/api/staff/fix" body={{ action: "plan-remove", id: p.plan.id }} label="Remove" ghost confirmText="Remove this planned job?" /></td></tr>
          ))}</tbody></table>}
        <ActionForm endpoint="/api/staff/fix" action="plan-add" reset className="row wrap" okText="Planned">
          <input name="title" placeholder="Job, e.g. Service the boiler" required />
          <select name="every">{Object.entries(EVERY).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
          <label className="small">First due <input type="date" name="startOn" defaultValue={today} required /></label>
          <select name="locationId"><option value="">Anywhere</option>{locs.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select>
          <input name="contractor" placeholder="Contractor (optional)" />
          <label className="toggle small"><input type="checkbox" name="proof" /> Proof needed</label>
          <button className="btn sm">Add</button>
        </ActionForm>
      </section>

      <section className="panel stack">
        <div className="row"><h3>Places and QR codes</h3><span className="muted small">Print and stick one in each place: anyone can scan it to report a problem, no app needed.</span></div>
        <div className="row wrap" style={{ gap: 12, justifyContent: "flex-start" }}>
          {qrs.map((l) => (
            <div key={l.id} className="card stack" style={{ padding: 10, width: 160, gap: 4, textAlign: "center" }}>
              <div style={{ width: 120, margin: "0 auto" }} dangerouslySetInnerHTML={{ __html: l.svg }} />
              <b className="small">{l.name}</b><a className="muted" style={{ fontSize: 11 }} href={l.url} target="_blank">Scan to report a problem</a>
              <ActionButton url="/api/staff/fix" body={{ action: "location-remove", id: l.id }} label="Remove" ghost confirmText={`Remove ${l.name}? Its QR code stops working.`} />
            </div>
          ))}
        </div>
        <ActionForm endpoint="/api/staff/fix" action="location-add" reset className="row wrap" okText="Added">
          <input name="name" placeholder="e.g. Gents, Cellar, Room 4, Beer garden" required />
          <button className="btn sm">Add place</button>
        </ActionForm>
      </section>

      <section className="panel stack">
        <div className="row"><h3>Done recently</h3><a className="btn sm ghost" href="/api/staff/fix">Download the record (CSV)</a></div>
        <span className="muted small">Every finished job with who, when, notes and photos: for inspectors, insurers and fire safety checks.</span>
        {done.slice(0, 10).map((r) => <FixCard key={r.task.id} r={r} today={today} />)}
      </section>
    </div>
  );
}
