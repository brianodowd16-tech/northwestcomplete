import { localDate } from "@round/core";
import { DayCloseView } from "@/components/DayClose";
import { StaffNav } from "@/components/StaffNav";
import { VenueTheme } from "@/components/VenueTheme";
import { requireStaffFor } from "@/lib/server";

export const dynamic = "force-dynamic";

/** End of day: cash-out and reconciliation for this business unit. */
export default async function Page({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ d?: string }> }) {
  const { slug } = await params;
  const { staff, venue } = await requireStaffFor(slug, { admin: true });
  const q = (await searchParams).d, today = localDate(new Date(), venue.timezone);
  const date = q && /^\d{4}-\d{2}-\d{2}$/.test(q) && q <= today ? q : today;
  return (
    <div className="page stack" style={{ maxWidth: 900 }}>
      <VenueTheme color={venue.brandColor} />
      <div>
        <div className="label">{venue.name}</div>
        <StaffNav setup={venue.status === "setup"} slug={slug} current="close-office" admin={staff.role === "admin"} />
        <h1 style={{ fontSize: 26 }}>Day close</h1>
      </div>
      <DayCloseView venue={venue} staff={staff} date={date} base={`/office/${slug}/close`} office={true} />
    </div>
  );
}
