import { photo } from "@round/db/maintenance";
import { venueById } from "@round/db/services";
import { currentStaff } from "@/lib/server";

/** A task photo: for the venue's staff, or the contractor holding the task's link (?t=). */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const id = (await ctx.params).id;
  if (!/^[0-9a-f-]{36}$/.test(id)) return new Response("Not found", { status: 404 });
  const staff = await currentStaff();
  const p = await photo(staff ? await venueById(staff.venueId) : null, id, new URL(req.url).searchParams.get("t"));
  if (!p) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(p.data), { headers: { "Content-Type": p.mime, "Cache-Control": "private, max-age=86400" } });
}
