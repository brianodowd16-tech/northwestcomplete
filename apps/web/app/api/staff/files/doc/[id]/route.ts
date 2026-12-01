import { documentFile } from "@round/db/files";
import { venueById } from "@round/db/services";
import { currentStaff } from "@/lib/server";

/** A document from an employee's file: only for that employee and managers. Served inert (no scripts). */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const staff = await currentStaff();
  const id = (await ctx.params).id;
  if (!staff || !/^[0-9a-f-]{36}$/.test(id)) return new Response("Not found", { status: 404 });
  const d = await documentFile(await venueById(staff.venueId), staff, id).catch(() => null);
  if (!d) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(d.data), { headers: { "Content-Type": d.mime, "Content-Disposition": `inline; filename="${d.fileName.replace(/"/g, "")}"`, "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "sandbox", "Cache-Control": "private, no-store" } });
}
