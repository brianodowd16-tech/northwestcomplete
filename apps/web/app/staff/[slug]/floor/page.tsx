import { TABLE_STATES, type TableState } from "@round/core";
import { floorPlan } from "@round/db/rooms";
import { StaffNav } from "@/components/StaffNav";
import { VenueTheme } from "@/components/VenueTheme";
import { requireStaffFor } from "@/lib/server";

export const dynamic = "force-dynamic";
const COLOUR: Record<TableState, string> = { free: "var(--sunk)", seated: "var(--surface)", ordered: "var(--warn-bg)", food_ready: "var(--ok-bg)", waiting: "var(--crit-bg)" };

/** The live floor plan: every table's state from orders, tabs and kitchen dockets. Refreshes every 20 seconds. */
export default async function Floor({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { staff, venue } = await requireStaffFor(slug);
  const plan = await floorPlan(venue);
  const count = (s: TableState) => plan.tables.filter((t) => t.state === s).length;
  return (
    <div className="page stack" style={{ maxWidth: 1000 }}>
      <meta httpEquiv="refresh" content="20" />
      <VenueTheme color={venue.brandColor} />
      <div>
        <div className="label">{venue.name}</div>
        <StaffNav setup={venue.status === "setup"} slug={slug} current="floor" admin={staff.role === "admin"} />
        <h1 style={{ fontSize: 26 }}>Floor plan</h1>
      </div>
      <div className="row wrap" style={{ gap: 6, justifyContent: "flex-start" }}>
        {(Object.keys(TABLE_STATES) as TableState[]).map((s) => <span key={s} className="chip" style={{ background: COLOUR[s], border: "1px solid var(--line)" }}>{TABLE_STATES[s]} {count(s)}</span>)}
        <span className="chip">{plan.bookingsSoon.n} booking{plan.bookingsSoon.n === 1 ? "" : "s"} in the next 2 hours ({plan.bookingsSoon.covers} people)</span>
      </div>
      {plan.tables.length === 0 ? <div className="empty">Add tables in Set-up › Tables to see the floor plan.</div> : (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(110px, 1fr))", gap: 10 }}>
          {plan.tables.map((t) => (
            <div key={t.number} className="card stack" style={{ padding: 12, gap: 2, textAlign: "center", background: COLOUR[t.state], borderColor: t.state === "waiting" ? "var(--crit)" : undefined }}>
              <b style={{ fontSize: 22 }}>{t.number}</b>
              <span className="small">{TABLE_STATES[t.state]}</span>
              {t.since && t.state !== "free" && <span className="muted" style={{ fontSize: 11 }}>{Math.round((Date.now() - new Date(t.since).getTime()) / 60_000)} min</span>}
            </div>
          ))}
        </div>
      )}
      <span className="muted small">Ordered and food ready come from table orders and the kitchen screen; seated from open tabs; waiting long means food not out 25 minutes after ordering.</span>
    </div>
  );
}
