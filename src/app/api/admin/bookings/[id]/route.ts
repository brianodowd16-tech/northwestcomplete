import { after } from "next/server";
import { z } from "zod";
import { isAdmin } from "@/lib/admin";
import { onCancelled } from "@/lib/automation";
import { setBookingStatus } from "@/lib/crm";
import { fail, json } from "@/lib/http-utils";

const Body = z.object({ status: z.enum(["confirmed", "cancelled", "completed", "no_show"]) });

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await isAdmin())) return fail("Unauthorised", 401);
  const p = Body.safeParse(await request.json().catch(() => null));
  if (!p.success) return fail("Invalid status.");
  const b = await setBookingStatus((await params).id, p.data.status, "staff");
  if (!b) return fail("Not found", 404);
  if (b.status === "cancelled") after(() => onCancelled(b, true));
  return json(b);
}
