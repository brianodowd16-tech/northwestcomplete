import { localDate, STATUS_NAMES } from "@round/core";
import { weekStart } from "@round/db/rota";
import { labourToday, offers, timesheets } from "@round/db/workforce";
import Link from "next/link";
import { ActionButton } from "@/components/ActionButton";
import { ActionForm } from "@/components/ActionForm";
import { eur } from "@/components/format";
import { StaffNav } from "@/components/StaffNav";
import { VenueTheme } from "@/components/VenueTheme";
import { requireStaffFor } from "@/lib/server";

export const dynamic = "force-dynamic";
const BAD = new Set(["late", "no_show", "left_early", "unrostered"]);

/** Clock-ins against the rota, breaks, approval before payroll, shift swaps, and labour against sales. */
export default async function Timesheets({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ w?: string }> }) {
  const { slug } = await params;
  const { staff, venue } = await requireStaffFor(slug, { admin: true });
  const tz = venue.timezone, today = localDate(new Date(), tz), q = (await searchParams).w;
  const from = weekStart(q && /^\d{4}-\d{2}-\d{2}$/.test(q) ? q : today, tz);
  const to = new Date(Date.parse(from + "T12:00:00Z") + 6 * 86_400_000).toISOString().slice(0, 10);
  const shiftWeek = (n: number) => new Date(Date.parse(from + "T12:00:00Z") + n * 86_400_000).toISOString().slice(0, 10);
  const [ts, live, offs] = await Promise.all([timesheets(venue, from, to), labourToday(venue), offers(venue)]);
  const tm = (d: Date) => d.toLocaleTimeString("en-IE", { timeZone: tz, hour: "2-digit", minute: "2-digit" });
  const hm = (d: Date) => d.toLocaleTimeString("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const claims = offs.filter((o) => o.status === "claimed");
  return (
    <div className="page stack" style={{ maxWidth: 1100 }}>
      <VenueTheme color={venue.brandColor} />
      <div>
        <div className="label">{venue.name}</div>
        <StaffNav setup={venue.status === "setup"} slug={slug} current="timesheets" admin={staff.role === "admin"} />
        <h1 style={{ fontSize: 26 }}>Timesheets</h1>
      </div>

      <div className="kpis">
        <div className="kpi"><span className="label">Labour today</span><b className="num">{live.pct == null ? eur(live.costCents) : `${live.pct}%`}</b><span className={`small ${live.pct != null && live.pct > live.targetPct ? "" : "muted"}`} style={live.pct != null && live.pct > live.targetPct ? { color: "#b42318" } : undefined}>{eur(live.costCents)} of {eur(live.netSalesCents)} net sales · target {live.targetPct}%</span></div>
        <div className="kpi"><span className="label">On now</span><b className="num">{live.onNow}</b></div>
        <div className="kpi"><span className="label">To approve this week</span><b className="num">{ts.toApprove}</b></div>
        <div className="kpi"><span className="label">Issues this week</span><b className="num">{ts.issues}</b></div>
      </div>

      {claims.length > 0 && (
        <section className="panel stack">
          <h3>Shift swaps and claims</h3>
          <table><tbody>{claims.map((o) => (
            <tr key={o.id}><td><b>{o.claimer}</b> takes {o.kind === "swap" ? `${o.from}'s shift` : "the open shift"}<div className="muted small">{o.startsAt.toLocaleDateString("en-IE", { timeZone: tz, weekday: "short", day: "numeric", month: "short" })} {tm(o.startsAt)}–{tm(o.endsAt)} · {o.role}{o.note ? ` · ${o.note}` : ""}</div></td>
              <td className="r"><span className="row" style={{ gap: 6, justifyContent: "flex-end" }}><ActionButton url="/api/staff/workforce" body={{ action: "decide", id: o.id, approve: "1" }} label="Approve" /><ActionButton url="/api/staff/workforce" body={{ action: "decide", id: o.id, approve: "0" }} label="Decline" ghost /></span></td></tr>
          ))}</tbody></table>
        </section>
      )}

      <section className="panel stack">
        <div className="row">
          <h3>Week of {new Date(from + "T12:00:00Z").toLocaleDateString("en-IE", { day: "numeric", month: "short" })}: {ts.paidHours} h · {eur(ts.costCents)}</h3>
          <span className="row" style={{ gap: 6 }}>
            <Link className="btn sm ghost" href={`?w=${shiftWeek(-7)}`}>‹ Week</Link><Link className="btn sm ghost" href={`?w=${shiftWeek(7)}`}>Week ›</Link>
            <ActionButton url="/api/staff/workforce" body={{ action: "approve", from, to }} label={`Approve all (${ts.toApprove})`} />
          </span>
        </div>
        <div style={{ overflowX: "auto" }}>
          <table><thead><tr><th>Who</th><th>Rota</th><th>Clocked</th><th>Break</th><th>Paid</th><th>Status</th><th /></tr></thead><tbody>
            {ts.rows.map((r) => {
              const w = r.worked;
              return (
                <tr key={(r.rotaId ?? "") + (r.workedId ?? "")}>
                  <td>{r.name}<div className="muted small">{new Date(r.at).toLocaleDateString("en-IE", { timeZone: tz, weekday: "short", day: "numeric" })}</div></td>
                  <td className="small num">{r.rota ? `${tm(r.rota.startsAt)}–${tm(r.rota.endsAt)}` : "–"}</td>
                  <td className="small num">{w ? `${tm(w.clockIn)}–${w.clockOut ? tm(w.clockOut) : "now"}` : "–"}{w?.adjustNote && <div className="muted small">✎ {w.adjustNote}</div>}</td>
                  <td>{r.breaks ? <span className={`chip ${r.breaks.ok ? "" : w?.clockOut ? "bad" : "warn"}`} title={`Needed by law: ${r.breaks.need} min`}>{r.breaks.taken} min{r.breaks.ok ? "" : ` (needs ${r.breaks.need})`}</span> : "–"}</td>
                  <td className="small num">{w ? `${(r.paidMinutes / 60).toFixed(2)} h · ${eur(r.costCents)}` : "–"}</td>
                  <td>{r.status.map((s) => <span key={s} className={`chip ${BAD.has(s) ? "bad" : s === "on_time" ? "ok" : ""}`} style={{ marginRight: 4 }}>{STATUS_NAMES[s]}{s === "late" ? ` ${r.lateMin}m` : s === "left_early" ? ` ${r.earlyMin}m` : ""}</span>)}{r.overMin > 0 && <span className="chip warn">+{r.overMin}m</span>}{w?.approvedAt && <span className="chip ok">Approved</span>}</td>
                  <td className="r">{w && (
                    <details><summary className="small">Edit</summary>
                      <ActionForm endpoint="/api/staff/workforce" action="adjust" className="stack" okText="Saved">
                        <input type="hidden" name="id" value={w.id} />
                        <input type="date" name="date" defaultValue={localDate(w.clockIn, tz)} />
                        <div className="row" style={{ gap: 4 }}><input name="start" type="time" defaultValue={hm(w.clockIn)} /><input name="end" type="time" defaultValue={w.clockOut ? hm(w.clockOut) : ""} required /></div>
                        <input name="break" type="number" min={0} defaultValue={w.breakMinutes} placeholder="Break min" />
                        <input name="reason" placeholder="Why (kept)" required />
                        <button className="btn sm">Save and approve</button>
                      </ActionForm>
                    </details>
                  )}</td>
                </tr>
              );
            })}
          </tbody></table>
        </div>
        <span className="muted small">Late or left early counts after {5} minutes. Breaks by law: 15 minutes after 4½ hours, 30 after 6. Pay uses these times less breaks; approve before running payroll.</span>
      </section>

      <div className="two">
        <ActionForm endpoint="/api/staff/workforce" action="add" reset okText="Added">
          <h3>Add missing hours</h3>
          <select name="staffId">{ts.team.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
          <div className="row wrap" style={{ gap: 4 }}><input type="date" name="date" defaultValue={today} required /><input name="start" type="time" required /><input name="end" type="time" required /><input name="break" type="number" min={0} placeholder="Break min" /></div>
          <input name="reason" placeholder="Why, e.g. kiosk was down" required />
          <button className="btn sm">Add</button>
        </ActionForm>
        <ActionForm endpoint="/api/staff/workforce" action="open" reset okText="Posted">
          <h3>Post an open shift</h3>
          <span className="muted small">The team sees it under My shifts; the first to claim it waits for your approval.</span>
          <div className="row wrap" style={{ gap: 4 }}><input type="date" name="date" required min={today} /><input name="start" type="time" required /><input name="end" type="time" required />
            <select name="role">{["bar", "floor", "kitchen", "manager", "other"].map((r) => <option key={r}>{r}</option>)}</select></div>
          <input name="note" placeholder="Note (optional), e.g. Match night" />
          <button className="btn sm">Post</button>
        </ActionForm>
      </div>
      <ActionForm endpoint="/api/staff/workforce" action="target" className="row wrap" okText="Saved">
        <label className="small">Labour target (% of net sales) <input name="pct" type="number" min={5} max={80} defaultValue={venue.labourTargetPct} style={{ width: 70 }} /></label>
        <button className="btn sm ghost">Save</button>
      </ActionForm>
    </div>
  );
}
