import { employeeFile } from "@round/db/files";
import { EmployeeFile } from "@/components/EmployeeFile";
import { StaffNav } from "@/components/StaffNav";
import { VenueTheme } from "@/components/VenueTheme";
import { requireStaffFor } from "@/lib/server";

export const dynamic = "force-dynamic";

/** Your own HR file: documents, training and SOPs (with HR's sign-off), leave and your next shifts. */
export default async function MyFile({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { staff, venue } = await requireStaffFor(slug);
  const f = await employeeFile(venue, staff, staff.id);
  return (
    <div className="page stack" style={{ maxWidth: 820 }}>
      <VenueTheme color={venue.brandColor} />
      <div>
        <div className="label">{venue.name}</div>
        <StaffNav setup={venue.status === "setup"} slug={slug} current="file" admin={staff.role === "admin"} />
        <h1 style={{ fontSize: 26 }}>My file</h1>
      </div>
      <EmployeeFile f={f} hr={false} self tz={venue.timezone} />
    </div>
  );
}
