import { HIRE_STAGES, LEAVE_KINDS, RIGHT_TO_WORK, STAGE_NAMES } from "@round/core";
import { applications, jobPosts, peopleOverview, pendingLeave } from "@round/db/people";
import Link from "next/link";
import { ActionButton } from "@/components/ActionButton";
import { ActionForm } from "@/components/ActionForm";
import { StaffNav } from "@/components/StaffNav";
import { VenueTheme } from "@/components/VenueTheme";
import { appUrl, requireStaffFor } from "@/lib/server";

export const dynamic = "force-dynamic";

/** HR for the manager: leave to decide, each person's onboarding, contracts and right to work, and hiring. */
export default async function People({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { staff, venue } = await requireStaffFor(slug, { admin: true });
  const [people, leave, posts, apps] = await Promise.all([peopleOverview(venue), pendingLeave(venue), jobPosts(venue), applications(venue)]);
  const lastAddress = (people.find((p) => p.contract)?.contract?.terms as { employerAddress?: string } | undefined)?.employerAddress ?? "";
  return (
    <div className="page stack" style={{ maxWidth: 1000 }}>
      <VenueTheme color={venue.brandColor} />
      <div>
        <div className="label">{venue.name}</div>
        <StaffNav setup={venue.status === "setup"} slug={slug} current="hr" admin={staff.role === "admin"} />
        <h1 style={{ fontSize: 26 }}>HR</h1>
      </div>

      <div className="kpis">
        <div className="kpi"><span className="label">Leave to decide</span><b className="num">{leave.length}</b></div>
        <div className="kpi"><span className="label">Onboarding steps open</span><b className="num">{people.reduce((s, p) => s + p.todo, 0)}</b></div>
        <div className="kpi"><span className="label">New applicants</span><b className="num">{apps.filter((a) => a.a.stage === "new").length}</b></div>
        <div className="kpi"><span className="label">Right to work expiring</span><b className="num">{people.filter((p) => p.rtwSoon).length}</b></div>
      </div>

      {leave.length > 0 && (
        <section className="panel stack">
          <h3>Leave requests</h3>
          <table><tbody>{leave.map(({ r, name }) => (
            <tr key={r.id}><td>{name}<div className="muted small">{LEAVE_KINDS[r.kind].split(" (")[0]}{r.note ? ` · ${r.note}` : ""}</div></td><td className="small num">{r.fromDate}{r.toDate !== r.fromDate ? ` to ${r.toDate}` : ""} · {r.days} day{r.days > 1 ? "s" : ""}</td>
              <td className="r"><span className="row" style={{ gap: 6, justifyContent: "flex-end" }}><ActionButton url="/api/staff/people" body={{ action: "leave-decide", id: r.id, approve: "1" }} label="Approve" /><ActionButton url="/api/staff/people" body={{ action: "leave-decide", id: r.id, approve: "0" }} label="Decline" ghost /></span></td></tr>
          ))}</tbody></table>
        </section>
      )}

      <section className="panel stack">
        <h3>Team</h3>
        <div style={{ overflowX: "auto" }}>
          <table><thead><tr><th>Name</th><th>Contract</th><th>Right to work</th><th>Getting started</th></tr></thead><tbody>
            {people.map((p) => (
              <tr key={p.id}><td><Link href={`/office/${slug}/people/${p.id}`}>{p.name}</Link><div className="muted small">{p.hr?.emergencyContact ? `Emergency: ${p.hr.emergencyContact}` : "No emergency contact"}</div></td>
                <td>{p.contract ? <span className={`chip ${p.contract.signedAt ? "ok" : "warn"}`}>{p.contract.signedAt ? "Signed" : "Waiting to sign"}</span> : <span className="chip warn">None</span>}</td>
                <td>{p.hr?.rightToWork ? <span className={`chip ${p.rtwSoon ? "warn" : "ok"}`}>{RIGHT_TO_WORK[p.hr.rightToWork as keyof typeof RIGHT_TO_WORK].split(" (")[0]}{p.hr.rtwExpires ? ` to ${p.hr.rtwExpires}` : ""}</span> : <span className="chip warn">Not recorded</span>}</td>
                <td className="small">{p.todo ? p.steps.filter((s) => !s.done).map((s) => s.label.split(" (")[0]).join(" · ") : <span className="chip ok">All done</span>}</td></tr>
            ))}
          </tbody></table>
        </div>
        <div className="two">
          <ActionForm endpoint="/api/staff/people" action="contract" reset okText="Issued">
            <h3>Issue a contract</h3>
            <span className="muted small">The written statement of terms: the five core terms must be given within 5 days of starting. They sign by typing their name.</span>
            <select name="staffId" required>{people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
            <div className="two"><input name="jobTitle" placeholder="Job title" required /><input name="address" placeholder="Venue address" defaultValue={lastAddress} required /></div>
            <div className="two"><label className="small">Starts <input type="date" name="startDate" required /></label><label className="small">Ends (fixed term) <input type="date" name="endDate" /></label></div>
            <div className="two"><input name="rate" inputMode="decimal" placeholder="€ per hour" required /><input name="hours" inputMode="numeric" placeholder="Hours a week" required /></div>
            <label className="small">Probation (months, at most 6) <input name="probation" type="number" min={0} max={6} defaultValue={6} /></label>
            <button className="btn">Issue</button>
          </ActionForm>
          <ActionForm endpoint="/api/staff/people" action="rtw" reset okText="Recorded">
            <h3>Right to work</h3>
            <span className="muted small">Check the original document in person, then record the kind of permission and its expiry. Complete never keeps copies or numbers.</span>
            <select name="staffId" required>{people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
            <select name="rtw">{Object.entries(RIGHT_TO_WORK).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
            <label className="small">Expires (stamps and permits) <input type="date" name="expires" /></label>
            <button className="btn ghost">Record</button>
          </ActionForm>
        </div>
      </section>

      <section className="panel stack">
        <div className="row"><h3>Hiring</h3><a className="small" href={`/jobs/${venue.slug}`} target="_blank">Jobs page: {appUrl()}/jobs/{venue.slug}</a></div>
        {apps.length > 0 && (
          <div style={{ overflowX: "auto" }}><table><thead><tr><th>Applicant</th><th>Job</th><th>Stage</th><th /></tr></thead><tbody>
            {apps.map(({ a, post }) => (
              <tr key={a.id}><td>{a.name}<div className="muted small">{a.phone} · {a.email}{a.availability ? ` · ${a.availability}` : ""}</div>{a.note && <div className="small">{a.note}</div>}</td>
                <td className="small">{post}</td>
                <td><span className={`chip ${a.stage === "hired" ? "ok" : a.stage === "declined" ? "" : "warn"}`}>{STAGE_NAMES[a.stage]}</span></td>
                <td className="r">{a.stage !== "hired" && <span className="row wrap" style={{ gap: 4, justifyContent: "flex-end" }}>
                  {HIRE_STAGES.filter((s) => s !== a.stage && s !== "hired" && s !== "new").map((s) => <ActionButton key={s} url="/api/staff/people" body={{ action: "stage", id: a.id, stage: s }} label={STAGE_NAMES[s]} ghost />)}
                  <ActionButton url="/api/staff/people" body={{ action: "hire", id: a.id }} label="Hire" confirmText={`Hire ${a.name}? They'll get an email to set up their account.`} />
                </span>}</td></tr>
            ))}
          </tbody></table></div>
        )}
        <span className="muted small">Applicants not hired are deleted automatically after 6 months.</span>
        {posts.map((p) => <div key={p.id} className="row small"><span>{p.title}{p.pay ? ` · ${p.pay}` : ""}</span><ActionButton url="/api/staff/people" body={{ action: "job-open", id: p.id, open: p.open ? "0" : "1" }} label={p.open ? "Close" : "Reopen"} ghost /></div>)}
        <ActionForm endpoint="/api/staff/people" action="job-save" reset className="stack" okText="Posted">
          <div className="two"><input name="title" placeholder="Job title, e.g. Bar staff (weekends)" required /><input name="pay" placeholder="Pay, e.g. €14.50/h + tips" /></div>
          <input name="hours" placeholder="Hours, e.g. Fri–Sun evenings" />
          <textarea name="about" rows={2} placeholder="About the job" />
          <button className="btn sm" style={{ alignSelf: "flex-start" }}>Post job</button>
        </ActionForm>
      </section>
    </div>
  );
}
