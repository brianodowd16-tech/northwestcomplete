import { CHECKLISTS, localDate, type ChecklistKind, type CourseKey, type PointKind } from "@round/core";
import * as S from "@round/db/safety";
import { Forbidden, venueById } from "@round/db/services";
import { currentStaff, errorJson, json } from "@/lib/server";

/** The inspector's record (managers): ?from=&to= as CSV. */
export async function GET(req: Request) {
  const staff = await currentStaff();
  if (!staff || staff.role !== "admin") return new Response("Managers only", { status: 403 });
  const venue = await venueById(staff.venueId);
  const q = new URL(req.url).searchParams, to = q.get("to") || localDate(new Date(), venue.timezone), from = q.get("from") || to;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) return new Response("Bad dates", { status: 400 });
  return new Response(await S.safetyCsv(venue, from, to), { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="food-safety-${venue.slug}-${from}-to-${to}.csv"` } });
}

/** Staff log checks and take courses; managers set up check points and record outside certificates. */
export async function POST(req: Request) {
  try {
    const staff = await currentStaff();
    if (!staff) return json({ error: "Sign in" }, 401);
    const venue = await venueById(staff.venueId);
    const b = (await req.json()) as Record<string, unknown>;
    const str = (k: string) => String(b[k] ?? "");
    const manager = () => { if (staff.role !== "admin") throw new Forbidden("Managers only"); };
    switch (b.action) {
      case "temp": {
        const r = await S.logTemp(venue, staff, { pointId: str("pointId"), temp: str("temp"), item: str("item"), action: str("fix") });
        return json({ message: r.ok ? "Logged: in range" : "Logged with your action. Your manager will see it." });
      }
      case "checklist": {
        const kind = str("checklist") as ChecklistKind;
        const ticked = (CHECKLISTS[kind] ?? []).filter((_, i) => b[`t${i}`] === "on");
        const r = await S.logChecklist(venue, staff, { checklist: kind, ticked: [...ticked], action: str("fix") });
        return json({ message: r.ok ? "Checks done" : "Saved with your note" });
      }
      case "course": {
        const r = await S.completeCourse(venue, staff, str("course") as CourseKey, Array.isArray(b.answers) ? (b.answers as number[]) : []);
        return json({ ...r, message: r.passed ? `Passed: ${r.score}%` : `${r.score}%: you need 80% to pass` });
      }
      case "register": {
        const ok = str("result") !== "fail";
        await S.logRegister(venue, staff, { kind: str("kind"), ok, date: str("date"), seconds: str("minutes") ? Math.round(Number(str("minutes").replace(",", ".")) * 60) : null, note: str("note"), action: str("fix") });
        return json({ message: ok ? "Recorded in the register" : "Recorded with your action. Your manager will see it." });
      }
      case "assembly":
        manager();
        await S.setFireAssembly(venue, str("place"));
        return json({ message: "Saved" });
      case "point-add":
        manager();
        await S.addPoint(venue, str("name"), str("kind") as PointKind);
        return json({ message: "Added" });
      case "point-remove":
        manager();
        await S.removePoint(venue, str("id"));
        return json({ message: "Removed" });
      case "cert":
        manager();
        await S.addExternalCert(venue, staff, { staffId: str("staffId"), course: str("course") === "other" ? str("otherName") : str("course"), passedOn: str("passedOn"), expiresOn: str("expiresOn") || null });
        return json({ message: "Certificate recorded" });
    }
    return json({ error: "Unknown action" }, 400);
  } catch (e) {
    return errorJson(e);
  }
}
