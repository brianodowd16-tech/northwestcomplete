import { locationByCode } from "@round/db/maintenance";
import { notFound } from "next/navigation";
import { FixReport } from "@/components/Fix";
import { VenueTheme } from "@/components/VenueTheme";
import { loadVenue } from "@/lib/server";

export const dynamic = "force-dynamic";

/** The page behind a location's QR code: anyone (staff without the app, guests, contractors) reports a problem. */
export default async function QrReport({ params }: { params: Promise<{ slug: string; code: string }> }) {
  const { slug, code } = await params;
  const venue = await loadVenue(slug);
  const loc = await locationByCode(venue, code);
  if (!loc) notFound();
  return (
    <div className="page stack" style={{ maxWidth: 560 }}>
      <VenueTheme color={venue.brandColor} />
      <div><div className="label">{venue.name}</div><h1 style={{ fontSize: 26 }}>Something not right in the {loc.name}?</h1></div>
      <FixReport endpoint={`/api/fix/report/${venue.slug}/${loc.code}`} fixedLocation={loc.name} askName priorities={[["urgent", "Urgent: a safety risk"], ["normal", "Needs fixing"]]} />
      <span className="muted small">Please don&apos;t photograph people. Photos are only seen by the {venue.name} team and their contractors.</span>
    </div>
  );
}
