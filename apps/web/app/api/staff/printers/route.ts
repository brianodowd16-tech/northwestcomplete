import { addPrinter, removePrinter, reprint } from "@round/db/printing";
import { venueById } from "@round/db/services";
import { appUrl, currentStaff, errorJson, json } from "@/lib/server";

export async function POST(req: Request) {
  try {
    const staff = await currentStaff();
    if (!staff) return json({ error: "Sign in" }, 401);
    const venue = await venueById(staff.venueId);
    const b = (await req.json()) as Record<string, unknown>;
    if (b.action === "add") {
      const r = await addPrinter(venue, staff, { name: String(b.name ?? ""), station: b.station === "bar" ? "bar" : "kitchen" });
      return json({ message: `Added. In the printer's CloudPRNT settings, set the server URL to ${appUrl()}/api/print/${r.token} (shown once: copy it now)`, url: `${appUrl()}/api/print/${r.token}` });
    }
    if (b.action === "remove") return (await removePrinter(venue, staff, String(b.id ?? ""))), json({ message: "Removed" });
    if (b.action === "reprint") return (await reprint(venue, String(b.docketId ?? ""))), json({ message: "Sent to the printer again" });
    return json({ error: "Unknown action" }, 400);
  } catch (e) {
    return errorJson(e);
  }
}
