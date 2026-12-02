import { checkInTicket, refundTickets } from "@round/db/tickets";
import { venueById } from "@round/db/services";
import { currentStaff, errorJson, json, providerFor } from "@/lib/server";

/** Door check-in by code (any staff); refunds (managers, before the event starts). */
export async function POST(req: Request) {
  try {
    const staff = await currentStaff();
    if (!staff) return json({ error: "Sign in" }, 401);
    const venue = await venueById(staff.venueId);
    const b = (await req.json()) as Record<string, unknown>;
    if (b.action === "checkin") {
      const tk = await checkInTicket(venue, staff, String(b.code ?? ""));
      return json({ message: `✓ ${tk.qty} ${tk.qty > 1 ? "people" : "person"} in` });
    }
    if (b.action === "refund") {
      await refundTickets(venue, staff, String(b.id ?? ""), await providerFor(venue));
      return json({ message: "Refunded: the money goes back to their card and the tickets are back on sale" });
    }
    return json({ error: "Unknown action" }, 400);
  } catch (e) {
    return errorJson(e);
  }
}
