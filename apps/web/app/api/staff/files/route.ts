import { zonedToUtc, type DocCategory, type FunctionKind, type SignoffKind } from "@round/core";
import * as F from "@round/db/files";
import { venueById } from "@round/db/services";
import { currentStaff, errorJson, json } from "@/lib/server";

/** Employee files (upload, acknowledge, remove, HR sign-off) and function sheets (managers write, rostered staff read). */
export async function POST(req: Request) {
  try {
    const staff = await currentStaff();
    if (!staff) return json({ error: "Sign in" }, 401);
    const venue = await venueById(staff.venueId);
    const b = (await req.json()) as Record<string, unknown>;
    const s = (k: string) => String(b[k] ?? "");
    const when = (d: string, tm: string) => zonedToUtc(`${d}T${tm}`, venue.timezone);
    switch (b.action) {
      case "upload":
        await F.uploadDocument(venue, staff, { staffId: s("staffId") || staff.id, category: s("category") as DocCategory, title: s("title"), dataUrl: s("file"), fileName: s("fileName"), expiresOn: s("expiresOn") || null, needsAck: b.needsAck === true || b.needsAck === "on" });
        return json({ message: "Added to the file" });
      case "ack":
        await F.acknowledgeDocument(venue, staff, s("id"));
        return json({ message: "Thanks: acknowledged" });
      case "delete":
        await F.deleteDocument(venue, staff, s("id"));
        return json({ message: "Removed" });
      case "signoff":
        await F.signOff(venue, staff, { staffId: s("staffId"), kind: s("kind") as SignoffKind, ref: s("ref"), note: s("note") });
        return json({ message: "Signed off" });
      case "function": {
        const date = s("date"), endDate = s("endDate") || date;
        let endsAt = when(endDate, s("end"));
        const startsAt = when(date, s("start"));
        if (endsAt <= startsAt && !s("endDate")) endsAt = new Date(endsAt.getTime() + 86_400_000); // runs past midnight
        await F.saveFunction(venue, staff, { id: s("id") || undefined, kind: s("kind") as FunctionKind, title: s("title"), client: s("client"), startsAt, endsAt, guests: Number(s("guests") || 0), location: s("location"), details: s("details"), dietary: s("dietary"), file: s("file") ? { dataUrl: s("file"), fileName: s("fileName") } : null, extraStaff: Array.isArray(b.extraStaff) ? (b.extraStaff as string[]) : [] });
        return json({ message: s("id") ? "Updated: everyone on it is asked to read it again" : "Shared with the staff rostered on it" });
      }
      case "function-cancel":
        await F.cancelFunction(venue, staff, s("id"));
        return json({ message: "Marked cancelled" });
      case "function-read":
        await F.markFunctionRead(venue, staff, s("id"));
        return json({ message: "Thanks: marked as read" });
    }
    return json({ error: "Unknown action" }, 400);
  } catch (e) {
    return errorJson(e);
  }
}
