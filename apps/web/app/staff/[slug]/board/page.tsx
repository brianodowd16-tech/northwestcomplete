import { LEAVE_KINDS, onboardingSteps, POST_KINDS, SICK_PAY_DAYS } from "@round/core";
import { board, latestContract, leaveSummary, peopleOverview } from "@round/db/people";
import { ActionButton } from "@/components/ActionButton";
import { ActionForm } from "@/components/ActionForm";
import { StaffNav } from "@/components/StaffNav";
import { VenueTheme } from "@/components/VenueTheme";
import { requireStaffFor } from "@/lib/server";

export const dynamic = "force-dynamic";
const STATUS: Record<string, string> = { pending: "warn", approved: "ok", declined: "bad", cancelled: "" };

/** The team page: getting started, the noticeboard, shout-outs, your leave and your contract. */
export default async function Board({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { staff, venue } = await requireStaffFor(slug);
  const [b, leave, contract, overview] = await Promise.all([board(venue, staff.id), leaveSummary(venue, staff.id), latestContract(venue, staff.id), peopleOverview(venue)]);
  const me = overview.find((r) => r.id === staff.id);
  const steps = me?.steps ?? onboardingSteps({ contractSigned: false, rightToWork: false, mustReadLeft: 0, coursesLeft: 3, payrollReady: false });
  const todo = steps.filter((s) => !s.done);
  const fmt = (d: Date) => d.toLocaleDateString("en-IE", { day: "numeric", month: "short" });
  return (
    <div className="page stack" style={{ maxWidth: 760 }}>
      <VenueTheme color={venue.brandColor} />
      <div>
        <div className="label">{venue.name}</div>
        <StaffNav setup={venue.status === "setup"} slug={slug} current="board" admin={staff.role === "admin"} />
        <h1 style={{ fontSize: 26 }}>Noticeboard</h1>
      </div>

      {todo.length > 0 && (
        <section className="panel stack">
          <h3>Getting started: {steps.length - todo.length} of {steps.length} done</h3>
          {steps.map((s) => <div key={s.key} className="small">{s.done ? "✓" : "○"} {s.label}{s.key === "training" && !s.done ? <> · <a href={`/staff/${slug}/safety`}>Courses</a></> : null}</div>)}
        </section>
      )}

      {contract && !contract.signedAt && (
        <ActionForm endpoint="/api/staff/people" action="sign" okText="Signed">
          <input type="hidden" name="id" value={contract.id} />
          <h3>Your contract</h3>
          <pre style={{ whiteSpace: "pre-wrap", fontFamily: "inherit", fontSize: 14, margin: 0, maxHeight: 320, overflow: "auto" }}>{contract.text}</pre>
          <label className="field">Type your full name to sign ({staff.name})<input name="name" autoComplete="name" required /></label>
          <button className="btn">Sign</button>
        </ActionForm>
      )}

      <section className="panel stack">
        <h3>Noticeboard</h3>
        {b.posts.length === 0 && <div className="empty">Nothing posted yet.</div>}
        {b.posts.map((p) => (
          <article key={p.id} className="card stack" style={{ padding: 12, gap: 4, borderLeft: p.kind === "must_read" && !p.read ? "4px solid var(--warn)" : undefined }}>
            <div className="row"><b>{p.kind === "shoutout" ? `🎉 ${p.author} → ${p.to}` : p.title || POST_KINDS[p.kind]}</b><span className="muted small">{fmt(p.createdAt)}</span></div>
            <p style={{ margin: 0, whiteSpace: "pre-wrap" }}>{p.body}</p>
            <div className="row small">
              <span className="muted">{p.kind === "shoutout" ? "" : `${p.author}${p.kind === "must_read" ? ` · read by ${p.readBy} of ${b.team.length}` : ""}`}</span>
              <span className="row" style={{ gap: 6 }}>
                {p.kind === "must_read" && (p.read ? <span className="chip ok">Read</span> : <ActionButton url="/api/staff/people" body={{ action: "read", id: p.id }} label="I've read this" />)}
                {staff.role === "admin" && <ActionButton url="/api/staff/people" body={{ action: "post-delete", id: p.id }} label="Remove" ghost confirmText="Remove this post?" />}
              </span>
            </div>
          </article>
        ))}
        <ActionForm endpoint="/api/staff/people" action="post" reset className="stack" okText="Posted">
          <div className="row wrap" style={{ gap: 6, justifyContent: "flex-start" }}>
            <select name="kind">{(staff.role === "admin" ? ["shoutout", "notice", "must_read"] : ["shoutout"]).map((k) => <option key={k} value={k}>{POST_KINDS[k as keyof typeof POST_KINDS]}</option>)}</select>
            <select name="toStaffId" aria-label="For"><option value="">For (shout-outs)…</option>{b.team.filter((s) => s.id !== staff.id).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
            {staff.role === "admin" && <input name="title" placeholder="Title (notices)" />}
          </div>
          <textarea name="body" rows={2} placeholder={staff.role === "admin" ? "Thanks for… / This week… / Handbook…" : "Thanks for covering my shift!"} required />
          <button className="btn sm" style={{ alignSelf: "flex-start" }}>Post</button>
        </ActionForm>
      </section>

      <section className="panel stack">
        <h3>My leave</h3>
        <div className="kpis">
          <div className="kpi"><span className="label">Holiday earned this year</span><b className="num">{leave.holidayHoursEarned} h</b><span className="muted small">8% of {leave.workedHours} h worked</span></div>
          <div className="kpi"><span className="label">Holiday days booked</span><b className="num">{leave.annualDaysBooked}</b></div>
          <div className="kpi"><span className="label">Sick pay days left</span><b className="num">{leave.sickPayDaysLeft} of {SICK_PAY_DAYS}</b></div>
        </div>
        <ActionForm endpoint="/api/staff/people" action="leave" reset className="row wrap" okText="Sent">
          <select name="kind">{Object.entries(LEAVE_KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
          <label className="small">From <input type="date" name="from" required /></label>
          <label className="small">To <input type="date" name="to" /></label>
          <input name="note" placeholder="Note (optional)" />
          <button className="btn sm">Ask</button>
        </ActionForm>
        {leave.requests.length > 0 && <table><tbody>{leave.requests.map((r) => (
          <tr key={r.id}><td>{LEAVE_KINDS[r.kind].split(" (")[0]}</td><td className="small num">{r.fromDate}{r.toDate !== r.fromDate ? ` to ${r.toDate}` : ""} · {r.days} day{r.days > 1 ? "s" : ""}</td>
            <td className="r"><span className={`chip ${STATUS[r.status]}`}>{r.status}</span> {(r.status === "pending" || r.status === "approved") && <ActionButton url="/api/staff/people" body={{ action: "leave-cancel", id: r.id }} label="Cancel" ghost />}</td></tr>
        ))}</tbody></table>}
      </section>

      <section className="panel stack">
        <h3>My details</h3>
        {contract?.signedAt && <details><summary className="small">Your contract (signed {fmt(contract.signedAt)})</summary><pre style={{ whiteSpace: "pre-wrap", fontFamily: "inherit", fontSize: 14 }}>{contract.text}</pre></details>}
        <ActionForm endpoint="/api/staff/people" action="emergency" className="row wrap" okText="Saved">
          <input name="contact" defaultValue={me?.hr?.emergencyContact ?? ""} placeholder="Emergency contact: name and phone" style={{ flex: 1 }} />
          <button className="btn sm ghost">Save</button>
        </ActionForm>
      </section>
    </div>
  );
}
