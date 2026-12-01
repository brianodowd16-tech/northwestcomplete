import { employeeFile } from "@round/db/files";
import Link from "next/link";
import { notFound } from "next/navigation";
import { EmployeeFile } from "@/components/EmployeeFile";
import { StaffNav } from "@/components/StaffNav";
import { VenueTheme } from "@/components/VenueTheme";
import { requireStaffFor } from "@/lib/server";

export const dynamic = "force-dynamic";

/** HR's view of one employee's file, with sign-off and uploads. */
export default async function EmployeeFilePage({ params }: { params: Promise<{ slug: string; staffId: string }> }) {
  const { slug, staffId } = await params;
  const { staff, venue } = await requireStaffFor(slug, { admin: true });
  if (!/^[0-9a-f-]{36}$/.test(staffId)) notFound();
  const f = await employeeFile(venue, staff, staffId).catch(() => null);
  if (!f) notFound();
  return (
    <div className="page stack" style={{ maxWidth: 900 }}>
      <VenueTheme color={venue.brandColor} />
      <div>
        <div className="label">{venue.name}</div>
        <StaffNav setup={venue.status === "setup"} slug={slug} current="hr" admin />
        <Link href={`/office/${slug}/people`} className="label" style={{ textDecoration: "none" }}>‹ HR</Link>
        <h1 style={{ fontSize: 26 }}>Employee file</h1>
      </div>
      <EmployeeFile f={f} hr self={staff.id === staffId} tz={venue.timezone} />
    </div>
  );
}
