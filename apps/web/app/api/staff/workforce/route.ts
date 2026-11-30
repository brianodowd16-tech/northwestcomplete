import * as W from "@round/db/workforce";
import { Forbidden, venueById } from "@round/db/services";
import { currentStaff, errorJson, json } from "@/lib/server";

/** Staff swap and claim shifts; managers post open shifts, decide claims, fix and approve timesheets. */
export async function POST(req: Request) {
  try {
    const staff = await currentStaff();
    if (!staff) return json({ error: "Sign in" }, 401);
    const venue = await venueById(staff.venueId);
    const b = (await req.json()) as Record<string, string>;
    const manager = () => { if (staff.role !== "admin") throw new Forbidden("Managers only"); };
    switch (b.action) {
      case "swap":
        await W.offerSwap(venue, staff, b.id, b.note ?? "");
        return json({ message: "Offered to the team: you're still on it until a manager approves a swap" });
      case "claim":
        await W.claimOffer(venue, staff, b.id);
        return json({ message: "Claimed: waiting for your manager to approve" });
      case "cancel":
        await W.cancelOffer(venue, staff, b.id);
        return json({ message: "Cancelled" });
      case "open":
        manager();
        await W.postOpenShift(venue, { date: b.date, start: b.start, end: b.end, role: b.role, note: b.note });
        return json({ message: "Posted: the team can claim it under My shifts" });
      case "decide":
        manager();
        await W.decideOffer(venue, staff, b.id, b.approve === "1");
        return json({ message: b.approve === "1" ? "Approved: the rota is updated" : "Declined: it's open again" });
      case "adjust":
        manager();
        await W.adjustShift(venue, staff, b.id, { date: b.date, start: b.start, end: b.end, breakMinutes: Number(b.break || 0), reason: b.reason ?? "" });
        return json({ message: "Timesheet corrected and approved" });
      case "add":
        manager();
        await W.addWorked(venue, staff, { staffId: b.staffId, date: b.date, start: b.start, end: b.end, breakMinutes: Number(b.break || 0), reason: b.reason ?? "" });
        return json({ message: "Hours added" });
      case "approve": {
        manager();
        const n = await W.approveTimesheets(venue, staff, b.from, b.to);
        return json({ message: n ? `${n} timesheet${n > 1 ? "s" : ""} approved` : "Nothing waiting" });
      }
      case "target":
        manager();
        await W.setLabourTarget(venue, Number(b.pct));
        return json({ message: "Target saved" });
    }
    return json({ error: "Unknown action" }, 400);
  } catch (e) {
    return errorJson(e);
  }
}
