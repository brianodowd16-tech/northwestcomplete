import { applyForJob } from "@round/db/people";
import { venueBySlug } from "@round/db/services";
import { allow, clientIp } from "@/lib/ratelimit";
import { errorJson, json } from "@/lib/server";

/** Public: apply for a job. A few applications an hour per address, against spam. */
export async function POST(req: Request, ctx: { params: Promise<{ slug: string }> }) {
  try {
    if (!(await allow(`jobs:${await clientIp()}`, 5, 3_600_000))) return json({ error: "Too many applications: try again later" }, 429);
    const venue = await venueBySlug((await ctx.params).slug);
    const b = (await req.json()) as Record<string, string>;
    await applyForJob(venue, { postId: b.postId, name: b.name, email: b.email, phone: b.phone, availability: b.availability, note: b.note, consent: b.consent === "on" });
    return json({ message: `Thanks! ${venue.name} will be in touch.` });
  } catch (e) {
    return errorJson(e);
  }
}
