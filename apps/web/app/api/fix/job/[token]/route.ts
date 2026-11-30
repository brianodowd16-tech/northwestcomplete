import { contractorDone, taskByToken } from "@round/db/maintenance";
import { venueBySlug } from "@round/db/services";
import { errorJson, json } from "@/lib/server";

/** A contractor marks their job done from the link they were sent. */
export async function POST(req: Request, ctx: { params: Promise<{ token: string }> }) {
  try {
    const token = (await ctx.params).token;
    const job = await taskByToken(token);
    if (!job) return json({ error: "This link has expired or the job is closed" }, 404);
    const b = (await req.json()) as Record<string, string>;
    await contractorDone(await venueBySlug(job.slug), token, { note: b.note, photo: b.photo });
    return json({ message: "Thanks: marked done" });
  } catch (e) {
    return errorJson(e);
  }
}
