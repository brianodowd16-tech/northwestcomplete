import { DENOMS, parseEuro } from "@round/core";
import { closeDay, countDrawer, recordCashEvent, reopenDay, setDrawers } from "@round/db/dayclose";
import { venueById } from "@round/db/services";
import { currentStaff, errorJson, json } from "@/lib/server";

/** End of day: staff count drawers; a manager signs the day off or reopens it. */
export async function POST(req: Request) {
  try {
    const staff = await currentStaff();
    if (!staff) return json({ error: "Sign in" }, 401);
    const venue = await venueById(staff.venueId);
    const b = (await req.json()) as Record<string, unknown>;
    const s = (k: string) => String(b[k] ?? "").trim();
    const money = (k: string) => (s(k) ? parseEuro(s(k)) : 0);
    const date = s("date");
    switch (b.action) {
      case "count": {
        const denoms = Object.fromEntries(DENOMS.map((d) => [String(d), s(`d${d}`) || "0"]));
        const r = await countDrawer(venue, staff, date, { drawer: s("drawer"), floatCents: money("float"), denoms, paidOutCents: money("paidOut"), paidOutNote: s("paidOutNote"), note: s("note") });
        return json({ message: `${r.drawer}: €${(r.countedCents / 100).toFixed(2)} counted` });
      }
      case "close": {
        const r = await closeDay(venue, staff, date, { terminalCents: s("terminal") ? parseEuro(s("terminal")) : null, nextFloatCents: money("nextFloat"), bagRef: s("bagRef"), cashReason: s("cashReason"), cardReason: s("cardReason"), note: s("note") });
        return json({ message: `Day closed. Lodge €${(r.lodgementCents / 100).toFixed(2)}${r.bagRef ? ` (bag ${r.bagRef})` : ""}` });
      }
      case "cash": {
        const kind = s("kind") === "drop" ? "drop" : s("kind") === "pay_in" ? "pay_in" : "paid_out";
        const r = await recordCashEvent(venue, staff, { drawer: s("drawer"), kind, cents: money("amount"), note: s("note") });
        return json({ message: `${kind === "drop" ? "Safe drop" : kind === "pay_in" ? "Pay in" : "Paid out"} of €${(r.cents / 100).toFixed(2)} recorded on ${r.drawer}` });
      }
      case "drawers": {
        const list = await setDrawers(venue, staff, s("list").split(","));
        return json({ message: `Drawers: ${list.join(", ")}` });
      }
      case "reopen":
        await reopenDay(venue, staff, date, s("reason"));
        return json({ message: "Reopened: recount and close it again" });
    }
    return json({ error: "Unknown action" }, 400);
  } catch (e) {
    return errorJson(e);
  }
}
