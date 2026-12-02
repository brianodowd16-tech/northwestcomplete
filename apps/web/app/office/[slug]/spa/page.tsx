import { notFound } from "next/navigation";
import { SpaView } from "@/components/HotelDesk";
import { StaffNav } from "@/components/StaffNav";
import { VenueTheme } from "@/components/VenueTheme";
import { requireStaffFor } from "@/lib/server";

export const dynamic = "force-dynamic";

/** Spa (hotels only). */
export default async function Page({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ day?: string }> }) {
  const { slug } = await params;
  const day = (await searchParams).day === "1" ? 1 : 0;
  const { staff, venue } = await requireStaffFor(slug, { admin: true });
  if (venue.kind !== "hotel") notFound();
  return (
    <div className="page stack" style={{ maxWidth: 1000 }}>
      <VenueTheme color={venue.brandColor} />
      <div>
        <div className="label">{venue.name}</div>
        <StaffNav setup={venue.status === "setup"} slug={slug} current="spa-office" admin={staff.role === "admin"} />
        <h1 style={{ fontSize: 26 }}>Spa</h1>
      </div>
      <SpaView venue={venue} day={day} base={`/office/${slug}/spa`} pmsHref={`/office/${slug}/frontdesk`} />
    </div>
  );
}
