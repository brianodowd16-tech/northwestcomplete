import { localDate, type Every, type FixStatus, type Priority } from "@round/core";
import * as M from "@round/db/maintenance";
import { Forbidden, venueById } from "@round/db/services";
import { appUrl, currentStaff, errorJson, json } from "@/lib/server";

/** The maintenance record (managers): ?from=&to= as CSV. */
export async function GET(req: Request) {
  const staff = await currentStaff();
  if (!staff || staff.role !== "admin") return new Response("Managers only", { status: 403 });
  const venue = await venueById(staff.venueId);
  const q = new URL(req.url).searchParams, to = q.get("to") || localDate(new Date(), venue.timezone), from = q.get("from") || `${to.slice(0, 4)}-01-01`;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) return new Response("Bad dates", { status: 400 });
  return new Response(await M.fixCsv(venue, from, to), { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="maintenance-${venue.slug}-${from}-to-${to}.csv"` } });
}

/** Staff report, pick up and close tasks; managers set up places, planned jobs and contractor links. */
export async function POST(req: Request) {
  try {
    const staff = await currentStaff();
    if (!staff) return json({ error: "Sign in" }, 401);
    const venue = await venueById(staff.venueId);
    const b = (await req.json()) as Record<string, string>;
    const manager = () => { if (staff.role !== "admin") throw new Forbidden("Managers only"); };
    switch (b.action) {
      case "report": {
        const task = await M.reportTask(venue, { staff }, { locationId: b.locationId || null, title: b.title, note: b.note, priority: b.priority as Priority, photo: b.photo });
        return json({ message: task.priority === "urgent" ? "Reported as urgent" : "Reported" });
      }
      case "update":
        await M.updateTask(venue, staff, b.id, { status: (b.status || undefined) as FixStatus | undefined, priority: (b.priority || undefined) as Priority | undefined, assignedTo: b.assignedTo === undefined ? undefined : b.assignedTo === "me" ? staff.id : b.assignedTo });
        return json({ message: "Updated" });
      case "done":
        await M.completeTask(venue, staff, b.id, { note: b.note, photo: b.photo });
        return json({ message: "Done ✓" });
      case "link": {
        manager();
        const token = await M.contractorLink(venue, b.id, b.contractor);
        return json({ url: `${appUrl()}/fix/job/${token}` });
      }
      case "location-add":
        manager();
        await M.addLocation(venue, b.name);
        return json({ message: "Added: print its QR code below" });
      case "location-remove":
        manager();
        await M.removeLocation(venue, b.id);
        return json({ message: "Removed" });
      case "plan-add":
        manager();
        await M.addPlan(venue, { title: b.title, every: b.every as Every, startOn: b.startOn, locationId: b.locationId || null, proof: b.proof === "on", contractor: b.contractor });
        return json({ message: "Planned" });
      case "plan-starter":
        manager();
        await M.addStarterPlans(venue);
        return json({ message: "Starter jobs added: edit or remove any that don't apply" });
      case "plan-remove":
        manager();
        await M.removePlan(venue, b.id);
        return json({ message: "Removed" });
    }
    return json({ error: "Unknown action" }, 400);
  } catch (e) {
    return errorJson(e);
  }
}
