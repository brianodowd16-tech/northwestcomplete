import { replyPrompt, signSession, type ComplaintStatus, type Gesture, type ReviewSource, type Segment } from "@round/core";
import * as E from "@round/db/experience";
import { Forbidden, venueById } from "@round/db/services";
import { draftReviewReply, assistantConfigured } from "@/lib/assistant";
import { sendEmail } from "@/lib/mail";
import { postGoogleReply, syncGoogleReviews } from "@/lib/reviews";
import { appUrl, currentStaff, errorJson, json, sessionSecret } from "@/lib/server";
import { renderCampaign } from "@round/core";

const euros = (v: string) => Math.round(Number(String(v).replace(",", ".")) * 100) || 0;

/** Complaints (any staff can take one on); reviews, replies and campaigns (managers). */
export async function POST(req: Request) {
  try {
    const staff = await currentStaff();
    if (!staff) return json({ error: "Sign in" }, 401);
    const venue = await venueById(staff.venueId);
    const b = (await req.json()) as Record<string, string>;
    const manager = () => { if (staff.role !== "admin") throw new Forbidden("Managers only"); };
    switch (b.action) {
      case "complaint":
        await E.updateComplaint(venue, staff, b.id, { status: (b.status || undefined) as ComplaintStatus | undefined, ownerId: b.ownerId || undefined, resolution: b.resolution, gesture: (b.gesture || undefined) as Gesture | undefined, gestureCents: euros(b.amount), rootCause: b.rootCause });
        return json({ message: b.status === "resolved" ? "Resolved" : "Updated" });
      case "review-sync": {
        manager();
        const r = await syncGoogleReviews(venue);
        return r.result === "done" ? json({ message: `${r.added} new Google review${r.added === 1 ? "" : "s"}` }) : json({ error: "Connect Google Business Profile in Social first" }, 400);
      }
      case "review-add":
        manager();
        await E.addReview(venue, { source: b.source as ReviewSource, rating: Number(b.rating), text: b.text, author: b.author, date: b.date });
        return json({ message: "Added" });
      case "review-draft": {
        manager();
        if (!assistantConfigured()) return json({ error: "Drafting needs ANTHROPIC_API_KEY on the server" }, 503);
        const r = await E.reviewById(venue, b.id);
        const d = await draftReviewReply(replyPrompt(venue.name, r));
        return d.ok ? json({ draft: d.answer }) : json({ error: d.error }, 502);
      }
      case "review-reply": {
        manager();
        const r = await E.reviewById(venue, b.id);
        const posted = r.source === "google" && !r.externalId.startsWith("manual:") ? await postGoogleReply(venue, r.externalId, b.reply) : false;
        await E.saveReply(venue, staff, r.id, b.reply);
        return json({ message: posted ? "Posted on Google" : "Saved. Post it on the review site too." });
      }
      case "campaign-save":
        manager();
        await E.saveCampaign(venue, staff, { name: b.name, segment: b.segment as Segment, subject: b.subject, body: b.body });
        return json({ message: "Draft saved: check it, then send" });
      case "campaign-send": {
        manager();
        const { campaign, recipients } = await E.claimCampaign(venue, b.id);
        let n = 0;
        for (const r of recipients) {
          const token = signSession("unsub", r.id, sessionSecret(), 365 * 86_400_000);
          const m = renderCampaign(campaign, r, venue.name, `${appUrl()}/u/${encodeURIComponent(token)}`);
          if (await sendEmail(r.email, m.subject, m.text, staff.email, undefined, `campaign:${campaign.id}:${r.id}`).catch(() => false)) n++;
        }
        await E.recordCampaignSent(venue, campaign.id, n);
        return json({ message: `Sent to ${n} guest${n === 1 ? "" : "s"}` });
      }
    }
    return json({ error: "Unknown action" }, 400);
  } catch (e) {
    return errorJson(e);
  }
}
