import { unitsOf } from "@round/db/spending";
import { ReceiptReader } from "@/components/ReceiptReader";
import { StaffNav } from "@/components/StaffNav";
import { VenueTheme } from "@/components/VenueTheme";
import { requireStaffFor } from "@/lib/server";

export const dynamic = "force-dynamic";

/** Bought something for the venue? Snap the receipt: it goes straight into the books. */
export default async function Receipts({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { staff, venue } = await requireStaffFor(slug);
  return (
    <div className="page stack" style={{ maxWidth: 640 }}>
      <VenueTheme color={venue.brandColor} />
      <div>
        <div className="label">{venue.name}</div>
        <StaffNav setup={venue.status === "setup"} slug={slug} current="receipts" admin={staff.role === "admin"} />
        <h1 style={{ fontSize: 26 }}>Receipts</h1>
      </div>
      <section className="panel stack">
        <span className="muted small">Bought something for {venue.name}? Snap the receipt. It&apos;s read for you and goes into the books under the right heading and business unit. Paid with the company card, it matches the card payment by itself; paid with your own money, you&apos;re repaid.</span>
        <ReceiptReader endpoint="/api/staff/receipts" units={unitsOf(venue)} ownMoney label="📷 Snap a receipt" />
        <span className="muted small">Paying at another venue on Complete? Tick &ldquo;Business purchase&rdquo; at checkout instead: the receipt comes in by itself.</span>
      </section>
    </div>
  );
}
