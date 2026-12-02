import { featureOn, type RequestType } from "@round/core";
import { reportTask } from "@round/db/maintenance";
import * as R from "@round/db/rooms";
import { venueById } from "@round/db/services";
import { pullMewsStays, pullTrybe } from "@/lib/connect";
import { currentStaff, errorJson, json } from "@/lib/server";

/** Hotel operations: rooms, front desk, housekeeping, guest requests and lost property. */
export async function POST(req: Request) {
  try {
    const staff = await currentStaff();
    if (!staff) return json({ error: "Sign in" }, 401);
    const venue = await venueById(staff.venueId);
    const b = (await req.json()) as Record<string, unknown>;
    const s = (k: string) => String(b[k] ?? "");
    switch (b.action) {
      case "room-save":
        await R.saveRoom(venue, staff, { id: s("id") || undefined, name: s("name"), area: s("area"), roomType: s("roomType"), credits: Number(s("credits") || 10) });
        return json({ message: "Saved" });
      case "room-archive":
        await R.archiveRoom(venue, staff, s("id"));
        return json({ message: "Removed" });
      case "ooo":
        await R.setOutOfOrder(venue, staff, s("id"), b.on === true || b.on === "1", s("reason"));
        return json({ message: b.on === true || b.on === "1" ? "Out of order" : "Back in service: it needs a clean first" });
      case "stay":
        await R.addStay(venue, staff, { roomId: s("roomId"), guestName: s("guestName"), arrival: s("arrival"), departure: s("departure"), adults: Number(s("adults") || 2), note: s("note") });
        return json({ message: "Booked" });
      case "checkin": {
        const r = await R.checkIn(venue, staff, s("id"));
        return json({ message: r.warning ? `Checked in. Note: ${r.warning}` : "Checked in" });
      }
      case "checkout":
        await R.checkOut(venue, staff, s("id"));
        return json({ message: "Checked out: the room is on the housekeeping list" });
      case "mews-sync": {
        const r = await pullMewsStays(venue);
        if (r.result !== "done") return json({ error: "Mews isn't connected: add it in Set-up, Connections" }, 400);
        const parts = [`${r.added} new, ${r.updated} updated`];
        if (r.unknownRooms.length) parts.push(`no room here called ${r.unknownRooms.slice(0, 3).join(", ")}${r.unknownRooms.length > 3 ? "…" : ""} (name rooms as in Mews)`);
        if (r.unassigned) parts.push(`${r.unassigned} without a room in Mews yet`);
        return json({ message: `Synced from Mews: ${parts.join("; ")}` });
      }
      case "trybe-sync": {
        const r = await pullTrybe(venue);
        if (r.result === "not_set_up") return json({ error: "Trybe isn't connected: add it in Set-up, Integrations" }, 400);
        return r.result === "error" ? json({ error: r.error }, 502) : json({ message: `Synced from Trybe: ${r.bookings} bookings` });
      }
      case "cancel":
        await R.cancelStay(venue, staff, s("id"));
        return json({ message: "Cancelled" });
      case "plan": {
        const r = await R.planDay(venue, staff, Array.isArray(b.ids) ? (b.ids as string[]) : []);
        return json({ message: r.created ? `${r.created} room${r.created > 1 ? "s" : ""} shared out` : "Nothing new to plan" });
      }
      case "reassign":
        await R.reassign(venue, staff, s("id"), s("staffId"));
        return json({ message: "Reassigned" });
      case "task": {
        const r = await R.taskAction(venue, staff, s("id"), s("do") as "start" | "finish" | "pass" | "fail", s("note"));
        return json({ message: `${r.room}: ${r.status === "cleaning" ? "being cleaned" : r.status}` });
      }
      case "request": {
        const r = await R.addRequest(venue, staff, { roomId: s("roomId"), type: s("type") as RequestType, note: s("note") });
        if (r.type === "maintenance" && featureOn(venue.features, "maintenance")) await reportTask(venue, { staff }, { title: `${r.room}: ${r.note || "guest reports something broken"}`.slice(0, 120), priority: "urgent" });
        return json({ message: r.type === "maintenance" ? "Logged, and added to Fix as urgent" : "Logged" });
      }
      case "request-done":
        await R.completeRequest(venue, staff, s("id"));
        return json({ message: "Done" });
      case "lost":
        await R.addLost(venue, staff, { description: s("description"), foundWhere: s("foundWhere"), roomId: s("roomId") || null });
        return json({ message: "Logged in lost property" });
      case "lost-close":
        await R.closeLost(venue, staff, s("id"), s("status") === "disposed" ? "disposed" : "returned", s("outcome"));
        return json({ message: "Closed" });
    }
    return json({ error: "Unknown action" }, 400);
  } catch (e) {
    return errorJson(e);
  }
}
