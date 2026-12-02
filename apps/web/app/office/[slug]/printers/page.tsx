import { printers } from "@round/db/printing";
import { ActionButton } from "@/components/ActionButton";
import { AddPrinter } from "@/components/AddPrinter";
import { StaffNav } from "@/components/StaffNav";
import { VenueTheme } from "@/components/VenueTheme";
import { requireStaffFor } from "@/lib/server";

export const dynamic = "force-dynamic";

/** Kitchen and bar printers: Star CloudPRNT printers poll Complete over the internet, no PC or app in the venue. */
export default async function Printers({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { staff, venue } = await requireStaffFor(slug, { admin: true });
  const list = await printers(venue);
  const seen = (d: Date | null) => (d ? (Date.now() - d.getTime() < 120_000 ? <span className="chip ok">Online</span> : <span className="chip warn">Last seen {d.toLocaleString("en-IE", { timeZone: venue.timezone, dateStyle: "short", timeStyle: "short" })}</span>) : <span className="chip plain">Not connected yet</span>);
  return (
    <div className="page stack" style={{ maxWidth: 800 }}>
      <VenueTheme color={venue.brandColor} />
      <div>
        <div className="label">{venue.name}</div>
        <StaffNav setup={venue.status === "setup"} slug={slug} current="printers" admin={staff.role === "admin"} />
        <h1 style={{ fontSize: 26 }}>Printers</h1>
      </div>
      <section className="panel stack">
        {list.length === 0 ? <div className="muted small">No printers yet. Dockets still show on the bar and kitchen screens.</div> : (
          <table><tbody>{list.map((p) => <tr key={p.id}><td><b>{p.name}</b><div className="muted small">{p.station === "kitchen" ? "Kitchen dockets" : "Bar dockets"}</div></td><td>{seen(p.lastSeenAt)}</td><td className="r"><ActionButton url="/api/staff/printers" body={{ action: "remove", id: p.id }} label="Remove" ghost confirmText={`Remove ${p.name}?`} /></td></tr>)}</tbody></table>
        )}
      </section>
      <AddPrinter />
    </div>
  );
}
