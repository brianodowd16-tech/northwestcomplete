import * as M from "@round/db/marketing";
import { errorJson, json, requireStaffFor } from "@/lib/server";

const euros = (v: unknown) => Math.round(Number(String(v ?? "").replace(/[€,\s]/g, "")) * 100);
const ints = (b: Record<string, unknown>, prefix: string) => Object.fromEntries(Object.entries(b).filter(([k]) => k.startsWith(prefix)).map(([k, v]) => [k.slice(prefix.length), Number(v)]));

/** Marketing hub actions (managers only): plan, spend, rebalance, partners. */
export async function POST(req: Request, ctx: { params: Promise<{ slug: string }> }) {
  try {
    const { slug } = await ctx.params;
    const { staff, venue } = await requireStaffFor(slug, { admin: true });
    const b = (await req.json()) as Record<string, unknown>;
    switch (b.action) {
      case "budget":
        await M.savePlan(venue, staff, { budgetCents: euros(b.budget) });
        return json({ message: "Budget saved" });
      case "split":
        await M.savePlan(venue, staff, b.kind === "goals" ? { goals: ints(b, "g_") } : { channels: ints(b, "c_") });
        return json({ message: "Split saved" });
      case "auto":
        await M.savePlan(venue, staff, { autoRebalance: b.on === true || b.on === "on" || b.on === "true" });
        return json({ message: "Saved" });
      case "spend":
        await M.recordSpend(venue, staff, { weekStart: String(b.weekStart ?? ""), channel: String(b.channel ?? ""), spendCents: euros(b.spend), revenueCents: euros(b.revenue) });
        return json({ message: "Week saved" });
      case "rebalance": {
        const r = await M.weeklyRebalance(venue, staff);
        return json({ message: r.moved ? `Moved ${r.moved} points: ${r.reason}` : `Nothing moved: ${r.reason}` });
      }
      case "partner":
        await M.addPartner(venue, staff, { name: String(b.name ?? ""), type: String(b.type ?? "") });
        return json({ message: "Partner added" });
      case "stage":
        await M.setPartnerStage(venue, staff, String(b.id ?? ""), String(b.stage ?? ""));
        return json({ message: "Updated" });
    }
    return json({ error: "Unknown action" }, 400);
  } catch (e) {
    return errorJson(e);
  }
}
