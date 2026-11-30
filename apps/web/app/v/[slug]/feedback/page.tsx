import { FeedbackForm } from "@/components/Experience";
import { loadVenue } from "@/lib/server";

export const dynamic = "force-dynamic";

/** Behind a feedback QR code: tell the team how it went (private; no sign-in needed). */
export default async function Feedback({ params }: { params: Promise<{ slug: string }> }) {
  const venue = await loadVenue((await params).slug);
  return (
    <div className="page stack" style={{ maxWidth: 520 }}>
      <div><div className="label">{venue.name}</div><h1 style={{ fontSize: 26 }}>Tell us how we did</h1></div>
      <FeedbackForm slug={venue.slug} anonymous />
      <span className="muted small">This goes privately to the {venue.name} team. Leave your contact details only if you&apos;d like a reply.</span>
    </div>
  );
}
