import { ALL_FEATURES } from "@round/core";
import { setFeatures } from "@round/db/admin";
import { managerFor } from "@/lib/office";
import { errorJson, json } from "@/lib/server";

/** Switch features on or off for this venue (form fields named after each feature). */
export async function POST(req: Request, ctx: { params: Promise<{ slug: string }> }) {
  try {
    const m = await managerFor((await ctx.params).slug);
    if (m instanceof Response) return m;
    const b = (await req.json().catch(() => null)) as Record<string, string> | null;
    if (!b) return json({ error: "Bad request" }, 400);
    await setFeatures(m.venue, ALL_FEATURES.filter((f) => b[f] === "on"));
    return json({ message: "Saved: the menus now show just what you use" });
  } catch (e) {
    return errorJson(e);
  }
}
