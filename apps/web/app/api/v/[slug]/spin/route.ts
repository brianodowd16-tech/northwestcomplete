import { venueBySlug } from "@round/db/services";
import { spin } from "@round/db/spin";
import { currentGuest, errorJson, json } from "@/lib/server";

/** Today's free spin for the signed-in member. The server picks the prize; the reels just show it. */
export async function POST(_req: Request, ctx: { params: Promise<{ slug: string }> }) {
  try {
    const guest = await currentGuest();
    if (!guest) return json({ error: "Sign in to spin" }, 401);
    const r = await spin(await venueBySlug((await ctx.params).slug), guest.id);
    return json(r);
  } catch (e) {
    return errorJson(e);
  }
}
