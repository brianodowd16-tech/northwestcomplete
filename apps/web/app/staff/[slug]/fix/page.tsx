import { localDate, PRIORITIES } from "@round/core";
import { locations, plans, tasks } from "@round/db/maintenance";
import { FixReport } from "@/components/Fix";
import { FixCard } from "@/components/FixCard";
import { StaffNav } from "@/components/StaffNav";
import { VenueTheme } from "@/components/VenueTheme";
import { requireStaffFor } from "@/lib/server";

export const dynamic = "force-dynamic";

/** Snap a fault and see what needs doing: urgent first, then planned jobs by due date. */
export default async function FixPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { staff, venue } = await requireStaffFor(slug);
  const [open, locs, ps] = await Promise.all([tasks(venue), locations(venue), plans(venue)]);
  const today = localDate(new Date(), venue.timezone);
  const proof = new Set(ps.filter((p) => p.plan.proof).map((p) => p.plan.id));
  const mine = open.filter((r) => r.task.assignedTo === staff.id);
  return (
    <div className="page stack" style={{ maxWidth: 760 }}>
      <VenueTheme color={venue.brandColor} />
      <div>
        <div className="label">{venue.name}</div>
        <StaffNav setup={venue.status === "setup"} slug={slug} current="fix" admin={staff.role === "admin"} />
        <h1 style={{ fontSize: 26 }}>Fix</h1>
      </div>
      <FixReport endpoint="/api/staff/fix" locations={locs.map((l) => ({ id: l.id, name: l.name }))} priorities={Object.entries(PRIORITIES).map(([k, v]) => [k, `${v.name}: ${v.hint}`])} />
      {mine.length > 0 && <section className="stack" style={{ gap: 8 }}><h3>With you</h3>{mine.map((r) => <FixCard key={r.task.id} r={r} today={today} proof={!!r.task.planId && proof.has(r.task.planId)} />)}</section>}
      <section className="stack" style={{ gap: 8 }}>
        <h3>To do ({open.length})</h3>
        {open.length === 0 ? <div className="empty">Nothing to fix. 🎉</div> : open.filter((r) => r.task.assignedTo !== staff.id).map((r) => <FixCard key={r.task.id} r={r} today={today} proof={!!r.task.planId && proof.has(r.task.planId)} />)}
      </section>
    </div>
  );
}
