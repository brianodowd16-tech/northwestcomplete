import { messagePhoto } from "@round/db/chat";
import { venueById } from "@round/db/services";
import { currentStaff } from "@/lib/server";

/** A chat photo, only for staff who can see that conversation. */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const staff = await currentStaff();
  const id = (await ctx.params).id;
  if (!staff || !/^[0-9a-f-]{36}$/.test(id)) return new Response("Not found", { status: 404 });
  const p = await messagePhoto(await venueById(staff.venueId), staff, id).catch(() => null);
  if (!p) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(p.data), { headers: { "Content-Type": p.mime, "Cache-Control": "private, max-age=86400" } });
}
