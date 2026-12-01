import { functions } from "@round/db/files";
import { FunctionCard } from "@/components/FunctionCard";
import { StaffNav } from "@/components/StaffNav";
import { VenueTheme } from "@/components/VenueTheme";
import { requireStaffFor } from "@/lib/server";

export const dynamic = "force-dynamic";

/** The weddings and corporate events you're rostered on, with their function sheets. */
export default async function StaffFunctions({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { staff, venue } = await requireStaffFor(slug);
  const list = await functions(venue, staff);
  const admin = staff.role === "admin";
  return (
    <div className="page stack" style={{ maxWidth: 820 }}>
      <VenueTheme color={venue.brandColor} />
      <div>
        <div className="label">{venue.name}</div>
        <StaffNav setup={venue.status === "setup"} slug={slug} current="functions" admin={admin} />
        <h1 style={{ fontSize: 26 }}>Functions</h1>
      </div>
      {list.length === 0 ? <div className="empty">No weddings or events on your shifts yet. When you&apos;re rostered on one, its function sheet appears here.</div> : list.map((f) => <FunctionCard key={f.id} f={f} tz={venue.timezone} manager={admin} editHref={admin ? `/office/${slug}/functions?edit=${f.id}` : undefined} />)}
    </div>
  );
}
