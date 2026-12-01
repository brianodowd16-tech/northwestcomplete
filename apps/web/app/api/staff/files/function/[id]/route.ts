import { functionFile } from "@round/db/files";
import { venueById } from "@round/db/services";
import { currentStaff } from "@/lib/server";

/** A function sheet's attachment: managers and the staff rostered on it. */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const staff = await currentStaff();
  const id = (await ctx.params).id;
  if (!staff || !/^[0-9a-f-]{36}$/.test(id)) return new Response("Not found", { status: 404 });
  const f = await functionFile(await venueById(staff.venueId), staff, id).catch(() => null);
  if (!f?.data || !f.mime) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(f.data), { headers: { "Content-Type": f.mime, "Content-Disposition": `inline; filename="${String(f.fileName).replace(/"/g, "")}"`, "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "sandbox", "Cache-Control": "private, no-store" } });
}
