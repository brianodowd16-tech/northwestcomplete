import { leaveFeedback } from "@round/db/experience";
import { managerEmails } from "@round/db/platform";
import { venueBySlug } from "@round/db/services";
import { sendEmail } from "@/lib/mail";
import { allow, clientIp } from "@/lib/ratelimit";
import { appUrl, currentGuest, errorJson, json } from "@/lib/server";

/** Private feedback: from a signed-in guest's order, or anonymously from a QR code. Rate-limited. */
export async function POST(req: Request, ctx: { params: Promise<{ slug: string }> }) {
  try {
    if (!(await allow(`feedback:${await clientIp()}`, 10, 3_600_000))) return json({ error: "Thanks: that's plenty for now" }, 429);
    const venue = await venueBySlug((await ctx.params).slug);
    const b = (await req.json()) as Record<string, string>;
    const guest = await currentGuest();
    const f = await leaveFeedback(venue, { rating: Number(b.rating), nps: b.nps === "" || b.nps == null ? null : Number(b.nps), comment: b.comment, orderId: guest && b.orderId ? b.orderId : null, customerId: guest?.id ?? null, contact: b.contact, name: b.name ?? guest?.name });
    if (f.rating <= 2) for (const to of await managerEmails(venue)) await sendEmail(to, `${f.rating}★ feedback at ${venue.name}`, `${f.comment || "(no comment)"}\n\nIt's on the Complaints board: ${appUrl()}/office/${venue.slug}/complaints`, undefined, undefined, `feedback:${f.id}:${to}`).catch(() => false);
    return json({ message: "Thank you: the team reads every one" });
  } catch (e) {
    return errorJson(e);
  }
}
