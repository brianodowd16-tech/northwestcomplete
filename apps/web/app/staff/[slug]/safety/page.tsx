import { CHECKLISTS, COURSES, fmtTemp, POINT_KINDS, type CourseKey } from "@round/core";
import { safetyDay, trainingMatrix } from "@round/db/safety";
import { ActionForm } from "@/components/ActionForm";
import { MyCourses } from "@/components/Course";
import { StaffNav } from "@/components/StaffNav";
import { VenueTheme } from "@/components/VenueTheme";
import { requireStaffFor } from "@/lib/server";

export const dynamic = "force-dynamic";

/** Food safety on the floor: what's due, a reading in two taps, opening and closing checks, and your training. */
export default async function SafetyPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { staff, venue } = await requireStaffFor(slug);
  const [day, matrix] = await Promise.all([safetyDay(venue), trainingMatrix(venue)]);
  const me = matrix.rows.find((r) => r.id === staff.id);
  const mine = (Object.keys(COURSES) as CourseKey[]).map((k) => ({ course: k, c: COURSES[k], status: me?.courses[k].status ?? "missing", expiresOn: me?.courses[k].expiresOn ?? null }));
  return (
    <div className="page stack" style={{ maxWidth: 760 }}>
      <VenueTheme color={venue.brandColor} />
      <div>
        <div className="label">{venue.name}</div>
        <StaffNav setup={venue.status === "setup"} slug={slug} current="safety" admin={staff.role === "admin"} />
        <h1 style={{ fontSize: 26 }}>Food safety</h1>
      </div>

      <section className="panel stack">
        <h3>Due today</h3>
        {day.due.length === 0 ? <div className="notice">✓ All of today&apos;s checks are done.</div> : (
          <div className="row wrap" style={{ justifyContent: "flex-start", gap: 6 }}>{day.due.map((d) => <span key={d.label} className="chip warn">{d.label}{d.left > 1 ? ` ×${d.left}` : ""}</span>)}</div>
        )}
      </section>

      {day.points.length > 0 ? (
        <ActionForm endpoint="/api/staff/safety" action="temp" reset okText="Logged">
          <h3>Log a temperature</h3>
          <div className="two">
            <label className="field">What<select name="pointId" required>{day.points.map((p) => <option key={p.id} value={p.id}>{p.name} ({POINT_KINDS[p.kind].rule})</option>)}</select></label>
            <label className="field">Reading °C<input name="temp" inputMode="decimal" placeholder="3.5" required /></label>
          </div>
          <label className="field">Food (for cooking, reheating, hot hold, cooling, deliveries)<input name="item" placeholder="e.g. chicken curry" /></label>
          <label className="field">If it&apos;s out of range: what did you do?<input name="fix" placeholder="e.g. moved food to cellar fridge, rang the engineer" /></label>
          <button className="btn block">Log it</button>
        </ActionForm>
      ) : <div className="notice">{staff.role === "admin" ? "Add your fridges, freezers and probes under Office › People › Food safety." : "Your manager hasn't set up the fridges and freezers yet."}</div>}

      {(["opening", "closing"] as const).map((k) => (
        <ActionForm key={k} endpoint="/api/staff/safety" action="checklist" reset okText="Checks done">
          <input type="hidden" name="checklist" value={k} />
          <h3>{k === "opening" ? "Opening" : "Closing"} checks {day.logs.some((l) => l.log.checklist === k) && <span className="chip ok">Done</span>}</h3>
          {CHECKLISTS[k].map((item, i) => <label key={i} className="toggle small"><input type="checkbox" name={`t${i}`} /> {item}</label>)}
          <label className="field">Anything not ticked: what did you do?<input name="fix" /></label>
          <button className="btn ghost block">Save {k} checks</button>
        </ActionForm>
      ))}

      <section className="panel stack">
        <h3>My training</h3>
        <MyCourses rows={mine} />
      </section>

      {day.logs.length > 0 && (
        <section className="panel stack">
          <h3>Logged today</h3>
          <table><tbody>{day.logs.map(({ log, point, staff: by }) => (
            <tr key={log.id}><td className="small num">{log.createdAt.toLocaleTimeString("en-IE", { hour: "2-digit", minute: "2-digit", timeZone: venue.timezone })}</td>
              <td>{log.checklist ? `${log.checklist === "opening" ? "Opening" : "Closing"} checks` : point}{log.item ? ` · ${log.item}` : ""}{log.action && <div className="muted small">{log.action}</div>}</td>
              <td className="r">{log.tempTenths != null && <span className="num">{fmtTemp(log.tempTenths)} </span>}<span className={`chip ${log.ok ? "ok" : "warn"}`}>{log.ok ? "OK" : "Action"}</span><div className="muted small">{by}</div></td></tr>
          ))}</tbody></table>
        </section>
      )}
    </div>
  );
}
