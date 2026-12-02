import { notFound } from "next/navigation";
import { FrontDeskView } from "@/components/HotelDesk";
import { StaffNav } from "@/components/StaffNav";
import { VenueTheme } from "@/components/VenueTheme";
import { requireStaffFor } from "@/lib/server";

export const dynamic = "force-dynamic";

/** Front desk (PMS) (hotels only). */
export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { staff, venue } = await requireStaffFor(slug, { admin: true });
  if (venue.kind !== "hotel") notFound();
  return (
    <div className="page stack" style={{ maxWidth: 1000 }}>
      <VenueTheme color={venue.brandColor} />
      <div>
        <div className="label">{venue.name}</div>
        <StaffNav setup={venue.status === "setup"} slug={slug} current="frontdesk-office" admin={staff.role === "admin"} />
        <h1 style={{ fontSize: 26 }}>Front desk (PMS)</h1>
      </div>
      <FrontDeskView venue={venue} spaHref={`/office/${slug}/spa`} />
    </div>
  );
}
