import { groupOverview } from "@round/db/group";
import { eur } from "@/components/format";
import { StaffNav } from "@/components/StaffNav";
import { VenueSwitch } from "@/components/VenueSwitch";
import { VenueTheme } from "@/components/VenueTheme";
import { requireStaffFor } from "@/lib/server";

export const dynamic = "force-dynamic";

/** Every venue of the business at a glance, and one tap into any of them. */
export default async function Group({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { staff, venue } = await requireStaffFor(slug, { admin: true });
  const rows = await groupOverview(staff);
  const total = (k: "today" | "week") => rows.reduce((s, r) => s + r[k].cents, 0);
  return (
    <div className="page stack" style={{ maxWidth: 1000 }}>
      <VenueTheme color={venue.brandColor} />
      <div>
        <div className="label">{venue.name}</div>
        <StaffNav setup={venue.status === "setup"} slug={slug} current="group" admin />
        <h1 style={{ fontSize: 26 }}>All venues</h1>
      </div>
      <div className="kpis">
        <div className="kpi"><span className="label">Venues</span><b className="num">{rows.length}</b></div>
        <div className="kpi"><span className="label">Sales today</span><b className="num">{eur(total("today"))}</b></div>
        <div className="kpi"><span className="label">Last 7 days</span><b className="num">{eur(total("week"))}</b></div>
        <div className="kpi"><span className="label">Alerts</span><b className="num">{rows.reduce((s, r) => s + r.alerts, 0)}</b></div>
      </div>
      <section className="panel stack">
        <div style={{ overflowX: "auto" }}><table><thead><tr><th>Venue</th><th className="r">Today</th><th className="r">7 days</th><th>Yesterday closed</th><th className="r">Alerts</th><th /></tr></thead><tbody>
          {rows.map((r) => (
            <tr key={r.venueId}><td><b>{r.name}</b>{r.status === "setup" && <span className="chip plain" style={{ marginLeft: 6 }}>Test mode</span>}</td>
              <td className="r num">{eur(r.today.cents)}<div className="muted small">{r.today.orders} orders</div></td><td className="r num">{eur(r.week.cents)}</td>
              <td>{r.yesterdayClosed ? <span className={`chip ${r.varianceCents ? "warn" : "ok"}`}>{r.varianceCents ? `Closed · ${eur(r.varianceCents)}` : "Closed ✓"}</span> : <span className="chip plain">Not yet</span>}</td>
              <td className="r">{r.alerts ? <span className="chip warn">{r.alerts}</span> : "—"}</td>
              <td className="r">{r.current ? <span className="muted small">You&apos;re here</span> : <VenueSwitch slug={r.slug} label="Open" />}</td></tr>
          ))}
        </tbody></table></div>
        <span className="muted small">Shows each venue of this business where your email has a manager account. Each venue&apos;s data, staff and money stay its own; to add a venue, invite yourself as a manager there (People › Team).</span>
      </section>
    </div>
  );
}
