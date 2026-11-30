import type { Priority } from "@round/core";
import { locationByCode, reportTask } from "@round/db/maintenance";
import { venueBySlug } from "@round/db/services";
import { allow, clientIp } from "@/lib/ratelimit";
import { errorJson, json } from "@/lib/server";

/** Anyone with a location's QR code reports a problem: no app or account. Rate-limited per address. */
export async function POST(req: Request, ctx: { params: Promise<{ slug: string; code: string }> }) {
  try {
    if (!(await allow(`fix:${await clientIp()}`, 10, 3_600_000))) return json({ error: "Too many reports: try again later" }, 429);
    const { slug, code } = await ctx.params;
    const venue = await venueBySlug(slug);
    const loc = await locationByCode(venue, code);
    if (!loc) return json({ error: "This code is no longer in use" }, 404);
    const b = (await req.json()) as Record<string, string>;
    await reportTask(venue, { name: b.name }, { locationId: loc.id, title: b.title, note: b.note, priority: (b.priority === "urgent" ? "urgent" : "normal") as Priority, photo: b.photo });
    return json({ message: "Thanks! The team has it." });
  } catch (e) {
    return errorJson(e);
  }
}
