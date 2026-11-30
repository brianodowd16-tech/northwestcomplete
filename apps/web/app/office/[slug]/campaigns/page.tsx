import { SEGMENTS, type Segment } from "@round/core";
import { campaigns, segmentCounts } from "@round/db/experience";
import { ActionButton } from "@/components/ActionButton";
import { ActionForm } from "@/components/ActionForm";
import { StaffNav } from "@/components/StaffNav";
import { VenueTheme } from "@/components/VenueTheme";
import { requireStaffFor } from "@/lib/server";

export const dynamic = "force-dynamic";

/** Email campaigns to guests who said yes to news, by segment. Every email has a one-click unsubscribe. */
export default async function Campaigns({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { staff, venue } = await requireStaffFor(slug, { admin: true });
  const [counts, list] = await Promise.all([segmentCounts(venue), campaigns(venue)]);
  return (
    <div className="page stack" style={{ maxWidth: 900 }}>
      <VenueTheme color={venue.brandColor} />
      <div>
        <div className="label">{venue.name}</div>
        <StaffNav setup={venue.status === "setup"} slug={slug} current="campaigns" admin={staff.role === "admin"} />
        <h1 style={{ fontSize: 26 }}>Email campaigns</h1>
      </div>
      <div className="row wrap" style={{ gap: 6, justifyContent: "flex-start" }}>{(Object.keys(SEGMENTS) as Segment[]).map((k) => <span key={k} className="chip">{SEGMENTS[k]}: <b className="num">{counts[k]}</b></span>)}</div>
      <ActionForm endpoint="/api/staff/guests" action="campaign-save" reset okText="Saved">
        <h3>New campaign</h3>
        <div className="row wrap" style={{ gap: 6 }}><input name="name" placeholder="Name (for you)" /><select name="segment">{(Object.keys(SEGMENTS) as Segment[]).map((k) => <option key={k} value={k}>{SEGMENTS[k]} ({counts[k]})</option>)}</select></div>
        <input name="subject" placeholder="Subject, e.g. Sunday roast is back, {first_name}" required maxLength={120} />
        <textarea name="body" rows={6} placeholder={"Hi {first_name},\n\n…"} required />
        <span className="muted small">Only guests who said yes to news get it, and each email ends with an unsubscribe link. Drinks price promotions (happy hours, cheap pints, 2-for-1s) are blocked by the Public Health (Alcohol) Act: promote food, events, rooms and music.</span>
        <button className="btn">Save draft</button>
      </ActionForm>
      <section className="panel stack">
        <h3>Campaigns</h3>
        {list.length === 0 ? <div className="empty">None yet.</div> : <table><tbody>{list.map((c) => (
          <tr key={c.id}><td>{c.name}<div className="muted small">{c.subject} · {SEGMENTS[c.segment as Segment]}</div></td>
            <td className="r">{c.status === "sent" ? <span className="chip ok">Sent to {c.recipients} · {c.sentAt?.toLocaleDateString("en-IE")}</span> : <ActionButton url="/api/staff/guests" body={{ action: "campaign-send", id: c.id }} label={`Send to ${counts[c.segment as Segment] ?? 0}`} confirmText={`Send "${c.subject}" to ${counts[c.segment as Segment] ?? 0} guests now?`} />}</td></tr>
        ))}</tbody></table>}
      </section>
    </div>
  );
}
