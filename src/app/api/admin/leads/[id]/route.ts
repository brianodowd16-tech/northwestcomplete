import { z } from "zod";
import { isAdmin } from "@/lib/admin";
import { addEvent, getLead, updateLead } from "@/lib/crm";
import { fail, json } from "@/lib/http-utils";
import { STAGES } from "@/lib/pipeline";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_: Request, { params }: Ctx) {
  if (!(await isAdmin())) return fail("Unauthorised", 401);
  const data = await getLead((await params).id);
  return data ? json(data) : fail("Not found", 404);
}

const Patch = z.object({
  stage: z.enum(STAGES.map((s) => s.id) as [string, ...string[]]).optional(),
  valueCents: z.number().int().min(0).max(100_000_000).optional(),
  note: z.string().trim().min(1).max(4000).optional(),
});

export async function PATCH(request: Request, { params }: Ctx) {
  if (!(await isAdmin())) return fail("Unauthorised", 401);
  const { id } = await params;
  const p = Patch.safeParse(await request.json().catch(() => null));
  if (!p.success) return fail("Invalid update.");
  if (p.data.stage || p.data.valueCents !== undefined) {
    const lead = await updateLead(id, { stage: p.data.stage as never, valueCents: p.data.valueCents });
    if (!lead) return fail("Not found", 404);
  }
  if (p.data.note) await addEvent(id, "note", p.data.note, "staff");
  return json(await getLead(id));
}
