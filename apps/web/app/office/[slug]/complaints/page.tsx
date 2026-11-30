import { COMPLAINT_CATEGORIES, type ComplaintCategory } from "@round/core";
import { complaints, complaintStats } from "@round/db/experience";
import { ComplaintCard } from "@/components/ComplaintCard";
import { StaffNav } from "@/components/StaffNav";
import { VenueTheme } from "@/components/VenueTheme";
import { requireStaffFor } from "@/lib/server";

export const dynamic = "force-dynamic";

/** Every complaint from first word to resolution, with what keeps causing them. */
export default async function Complaints({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { staff, venue } = await requireStaffFor(slug, { admin: true });
  const [open, done, s] = await Promise.all([complaints(venue), complaints(venue, { resolved: true }), complaintStats(venue)]);
  const h = (x: number | null) => (x == null ? "–" : x < 48 ? `${x} h` : `${Math.round(x / 24)} days`);
  return (
    <div className="page stack" style={{ maxWidth: 900 }}>
      <VenueTheme color={venue.brandColor} />
      <div>
        <div className="label">{venue.name}</div>
        <StaffNav setup={venue.status === "setup"} slug={slug} current="complaints" admin={staff.role === "admin"} />
        <h1 style={{ fontSize: 26 }}>Complaints</h1>
      </div>
      <div className="kpis">
        <div className="kpi"><span className="label">Open</span><b className="num">{open.length}</b></div>
        <div className="kpi"><span className="label">Last 90 days</span><b className="num">{s.total}</b></div>
        <div className="kpi"><span className="label">Average first response</span><b className="num">{h(s.avgHoursToRespond)}</b></div>
        <div className="kpi"><span className="label">Average to resolve</span><b className="num">{h(s.avgHoursToResolve)}</b></div>
      </div>
      {(s.byCategory.length > 0 || s.byRootCause.length > 0) && (
        <div className="notice">
          {s.byCategory.length > 0 && <>Most common: {s.byCategory.slice(0, 4).map(([k, n]) => `${COMPLAINT_CATEGORIES[k as ComplaintCategory] ?? k} (${n})`).join(", ")}. </>}
          {s.byRootCause.length > 0 && <>Root causes: {s.byRootCause.slice(0, 3).map(([k, n]) => `${k} (${n})`).join(", ")}.</>}
        </div>
      )}
      <section className="stack" style={{ gap: 8 }}>
        <div className="row"><h3>Open</h3><a className="btn sm ghost" href={`/staff/${slug}/knowhow`}>Log a complaint</a></div>
        {open.length === 0 ? <div className="empty">Nothing open.</div> : open.map((r) => <ComplaintCard key={r.c.id} r={r} />)}
      </section>
      <span className="muted small">Complaints come from staff, from private feedback of 2★ or less, and from public reviews of 2★ or less. Allergy and safety cases email you at once; anything without a response after 24 hours alerts you.</span>
      {done.length > 0 && <section className="stack" style={{ gap: 8 }}><h3>Resolved</h3>{done.slice(0, 15).map((r) => <ComplaintCard key={r.c.id} r={r} />)}</section>}
    </div>
  );
}
