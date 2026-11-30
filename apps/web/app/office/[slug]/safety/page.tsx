import { COURSES, EXTERNAL_CERTS, localDate, POINT_KINDS, type CourseKey } from "@round/core";
import { safetyDay, safetyHistory, trainingMatrix } from "@round/db/safety";
import { ActionButton } from "@/components/ActionButton";
import { ActionForm } from "@/components/ActionForm";
import { StaffNav } from "@/components/StaffNav";
import { VenueTheme } from "@/components/VenueTheme";
import { requireStaffFor } from "@/lib/server";

export const dynamic = "force-dynamic";
const CHIP: Record<string, [string, string]> = { valid: ["ok", "✓"], expiring: ["warn", "Renew"], expired: ["bad", "Expired"], missing: ["", "—"] };

/** Food safety and training for the manager: the last fortnight, check points, the training matrix, the inspector's record. */
export default async function OfficeSafety({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { staff, venue } = await requireStaffFor(slug, { admin: true });
  const [day, hist, m] = await Promise.all([safetyDay(venue), safetyHistory(venue, 14), trainingMatrix(venue)]);
  const today = localDate(new Date(), venue.timezone);
  const issues = hist.logs.filter((l) => !l.log.ok).slice(0, 10);
  return (
    <div className="page stack" style={{ maxWidth: 1000 }}>
      <VenueTheme color={venue.brandColor} />
      <div>
        <div className="label">{venue.name}</div>
        <StaffNav setup={venue.status === "setup"} slug={slug} current="compliance" admin={staff.role === "admin"} />
        <h1 style={{ fontSize: 26 }}>Food safety and training</h1>
      </div>

      <div className="kpis">
        <div className="kpi"><span className="label">Due today</span><b className="num">{day.due.length}</b></div>
        <div className="kpi"><span className="label">Days missed (14)</span><b className="num">{hist.days.slice(1).filter((d) => d.missed.length).length}</b></div>
        <div className="kpi"><span className="label">Out of range (14)</span><b className="num">{hist.days.reduce((s, d) => s + d.outOfRange, 0)}</b></div>
        <div className="kpi"><span className="label">Training to do</span><b className="num">{m.missing + m.expired}</b></div>
      </div>

      <section className="panel stack">
        <div className="row"><h3>Last 14 days</h3>
          <a className="btn sm ghost" href={`/api/staff/safety?from=${hist.days[hist.days.length - 1].date}&to=${today}`}>Download record for the inspector (CSV)</a></div>
        <div className="row wrap" style={{ justifyContent: "flex-start", gap: 4 }}>
          {[...hist.days].reverse().map((d) => (
            <span key={d.date} title={d.missed.length ? `Missed: ${d.missed.join(", ")}` : d.logged ? "All done" : "Nothing due"} className={`chip ${d.date === today ? "" : d.missed.length ? "warn" : d.logged ? "ok" : ""}`}>
              {new Date(d.date + "T12:00:00Z").toLocaleDateString("en-IE", { weekday: "short", day: "numeric" })}{d.outOfRange ? ` · ${d.outOfRange}⚠` : ""}
            </span>
          ))}
        </div>
        {issues.length > 0 && (
          <table><thead><tr><th>Date</th><th>Check</th><th>Action taken</th></tr></thead><tbody>
            {issues.map(({ log, point, staff: by }) => <tr key={log.id}><td className="small num">{log.date}</td><td>{log.checklist ? `${log.checklist} checks: ${(log.missed ?? []).join("; ")}` : `${point}: ${(log.tempTenths ?? 0) / 10} °C`}</td><td>{log.action}<div className="muted small">{by}</div></td></tr>)}
          </tbody></table>
        )}
      </section>

      <section className="panel stack">
        <h3>What staff check</h3>
        {day.points.length === 0 && <span className="muted small">Add each fridge and freezer (checked at opening and closing), plus a probe for cooking and hot holding and one for deliveries.</span>}
        <table><tbody>{day.points.map((p) => (
          <tr key={p.id}><td>{p.name}</td><td className="muted small">{POINT_KINDS[p.kind].name}: {POINT_KINDS[p.kind].rule}{POINT_KINDS[p.kind].daily ? ", twice a day" : ", as needed"}</td>
            <td className="r"><ActionButton url="/api/staff/safety" body={{ action: "point-remove", id: p.id }} label="Remove" ghost /></td></tr>
        ))}</tbody></table>
        <ActionForm endpoint="/api/staff/safety" action="point-add" reset className="row wrap" okText="Added">
          <input name="name" placeholder="e.g. Kitchen fridge 2" required />
          <select name="kind">{Object.entries(POINT_KINDS).map(([k, v]) => <option key={k} value={k}>{v.name}</option>)}</select>
          <button className="btn sm">Add</button>
        </ActionForm>
      </section>

      <section className="panel stack">
        <h3>Training</h3>
        <div style={{ overflowX: "auto" }}>
          <table><thead><tr><th>Staff</th>{(Object.keys(COURSES) as CourseKey[]).map((k) => <th key={k}>{COURSES[k].name}</th>)}<th>Other certificates</th></tr></thead><tbody>
            {m.rows.map((r) => (
              <tr key={r.id}><td>{r.name}</td>
                {(Object.keys(COURSES) as CourseKey[]).map((k) => { const c = r.courses[k]; return <td key={k}><span className={`chip ${CHIP[c.status][0]}`} title={c.expiresOn ? `Until ${c.expiresOn}` : undefined}>{CHIP[c.status][1]}</span></td>; })}
                <td className="small">{r.other.map((o) => <div key={o.course}>{o.course} <span className={`chip ${CHIP[o.status][0]}`}>{o.expiresOn ? `to ${o.expiresOn}` : "✓"}</span></div>)}</td></tr>
            ))}
          </tbody></table>
        </div>
        <span className="muted small">Staff take the courses on their phone under Food safety (4 to 6 minutes each, 80% to pass). Certificates done elsewhere: record them below. Only names and dates are kept.</span>
        <ActionForm endpoint="/api/staff/safety" action="cert" reset className="row wrap" okText="Recorded">
          <select name="staffId" required>{m.rows.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select>
          <select name="course">{EXTERNAL_CERTS.map((c) => <option key={c} value={c}>{c}</option>)}<option value="other">Other…</option></select>
          <input name="otherName" placeholder="Name (if other)" />
          <label className="small">Passed <input type="date" name="passedOn" required /></label>
          <label className="small">Expires <input type="date" name="expiresOn" /></label>
          <button className="btn sm">Record</button>
        </ActionForm>
      </section>
    </div>
  );
}
