// Food safety (HACCP) logs and staff training records. Grading rules live in @round/core (safety.ts).
import { addMonths, certStatus, checkChecklist, checkRegister, CHECKLIST_NAMES, CHECKLISTS, COURSES, REGISTER, registerAlerts, registerDue, type RegisterKind, dueToday, fmtTemp, localDate, parseTemp, POINT_KINDS, safetyAlerts, SafetyError, scoreQuiz, tempOk, type CertStatus, type ChecklistKind, type CourseKey, type PointKind } from "@round/core";
import { and, asc, desc, eq, gte, lte } from "drizzle-orm";
import { withTenant } from "./index";
import * as t from "./schema";
import type { Staff, Venue } from "./services";

const today = (venue: Venue, now = new Date()) => localDate(now, venue.timezone);
const dayBefore = (d: string) => new Date(Date.parse(d + "T12:00:00Z") - 86_400_000).toISOString().slice(0, 10);

export async function addPoint(venue: Venue, name: string, kind: PointKind) {
  if (!(kind in POINT_KINDS)) throw new SafetyError("Choose what it is");
  if (!name.trim()) throw new SafetyError("Give it a name, e.g. Bar fridge 1");
  return withTenant(venue.tenantId, (tx) => tx.insert(t.safetyPoint).values({ tenantId: venue.tenantId, venueId: venue.id, name: name.trim().slice(0, 60), kind }).returning());
}

export async function removePoint(venue: Venue, id: string) {
  await withTenant(venue.tenantId, (tx) => tx.update(t.safetyPoint).set({ active: false }).where(and(eq(t.safetyPoint.id, id), eq(t.safetyPoint.venueId, venue.id))));
}

const points = (venue: Venue) =>
  withTenant(venue.tenantId, (tx) => tx.select().from(t.safetyPoint).where(and(eq(t.safetyPoint.venueId, venue.id), eq(t.safetyPoint.active, true))).orderBy(asc(t.safetyPoint.createdAt)));

/** A temperature reading. Out of range must say what was done (moved food, binned it, called the engineer). */
export async function logTemp(venue: Venue, staff: Staff, input: { pointId: string; temp: string; item?: string; action?: string }) {
  const tenths = parseTemp(input.temp);
  return withTenant(venue.tenantId, async (tx) => {
    const [p] = await tx.select().from(t.safetyPoint).where(and(eq(t.safetyPoint.id, input.pointId), eq(t.safetyPoint.venueId, venue.id), eq(t.safetyPoint.active, true)));
    if (!p) throw new SafetyError("Choose what you checked");
    const ok = tempOk(p.kind, tenths);
    if (!ok && !input.action?.trim()) throw new SafetyError(`${fmtTemp(tenths)} is out of range (${POINT_KINDS[p.kind].rule}). Say what you did about it.`);
    const [row] = await tx.insert(t.safetyLog).values({ tenantId: venue.tenantId, venueId: venue.id, date: today(venue), pointId: p.id, tempTenths: tenths, item: input.item?.trim().slice(0, 80) || null, ok, action: input.action?.trim().slice(0, 300) || null, staffId: staff.id }).returning();
    return row;
  });
}

export async function logChecklist(venue: Venue, staff: Staff, input: { checklist: ChecklistKind; ticked: string[]; action?: string }) {
  if (!(input.checklist in CHECKLISTS)) throw new SafetyError("Which checks?");
  const r = checkChecklist(input.checklist, input.ticked, input.action);
  return withTenant(venue.tenantId, async (tx) => (await tx.insert(t.safetyLog).values({ tenantId: venue.tenantId, venueId: venue.id, date: today(venue), checklist: input.checklist, ok: r.ok, missed: r.missed, action: input.action?.trim().slice(0, 300) || null, staffId: staff.id }).returning())[0]);
}

async function logsBetween(venue: Venue, from: string, to: string) {
  return withTenant(venue.tenantId, (tx) =>
    tx
      .select({ log: t.safetyLog, point: t.safetyPoint.name, kind: t.safetyPoint.kind, staff: t.staffUser.name })
      .from(t.safetyLog)
      .leftJoin(t.safetyPoint, eq(t.safetyPoint.id, t.safetyLog.pointId))
      .leftJoin(t.staffUser, eq(t.staffUser.id, t.safetyLog.staffId))
      .where(and(eq(t.safetyLog.venueId, venue.id), gte(t.safetyLog.date, from), lte(t.safetyLog.date, to)))
      .orderBy(desc(t.safetyLog.createdAt)),
  );
}

/** Today's (or a day's) checks: what's set up, what's logged, what's still due. */
export async function safetyDay(venue: Venue, date = today(venue)) {
  const [pts, logs] = await Promise.all([points(venue), logsBetween(venue, date, date)]);
  return { date, points: pts, logs, due: dueToday(pts, logs.map((l) => l.log)) };
}

/** The last n days for the manager: each day's missed checks and out-of-range readings. */
export async function safetyHistory(venue: Venue, days = 14) {
  const to = today(venue);
  let from = to;
  for (let i = 1; i < days; i++) from = dayBefore(from);
  const [pts, logs] = await Promise.all([points(venue), logsBetween(venue, from, to)]);
  const out: { date: string; logged: number; outOfRange: number; missed: string[] }[] = [];
  for (let d = to, i = 0; i < days; i++, d = dayBefore(d)) {
    const day = logs.filter((l) => l.log.date === d).map((l) => l.log);
    // Only what existed that day: nothing counts as missed before the checks were set up.
    const set = pts.filter((p) => localDate(p.createdAt, venue.timezone) <= d);
    out.push({ date: d, logged: day.length, outOfRange: day.filter((l) => !l.ok).length, missed: set.length ? dueToday(set, day).map((x) => x.label) : [] });
  }
  return { days: out, logs };
}

/** The food safety record for an inspector, as CSV. */
export async function safetyCsv(venue: Venue, from: string, to: string) {
  const logs = (await logsBetween(venue, from, to)).reverse();
  const q = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const rows = logs.map(({ log, point, kind, staff }) =>
    [log.date, log.createdAt.toISOString().slice(11, 16), log.checklist ? CHECKLIST_NAMES[log.checklist] : point, kind ? POINT_KINDS[kind].name : "", log.item, log.tempTenths == null ? "" : (log.tempTenths / 10).toFixed(1), log.ok ? "OK" : "Not OK", (log.missed ?? []).join("; "), log.action, staff].map(q).join(","),
  );
  return ["Date,Time (UTC),Check,Type,Food,Temp °C,Result,Not ticked,Action taken,By", ...rows].join("\n") + "\n";
}

// ---------------------------------------------------------------- training

/** A staff member finishes a course on Complete. Only a pass is recorded; a fail just shows what to revisit. */
export async function completeCourse(venue: Venue, staff: Staff, course: CourseKey, answers: number[]) {
  if (!(course in COURSES)) throw new SafetyError("Unknown course");
  const r = scoreQuiz(course, answers);
  if (!r.passed) return { ...r, record: null };
  const passedOn = today(venue), months = COURSES[course].renewMonths;
  const [record] = await withTenant(venue.tenantId, (tx) => tx.insert(t.trainingRecord).values({ tenantId: venue.tenantId, venueId: venue.id, staffId: staff.id, course, source: "complete", score: r.score, passedOn, expiresOn: months ? addMonths(passedOn, months) : null, recordedBy: staff.id }).returning());
  return { ...r, record };
}

/** A manager records a certificate done elsewhere. */
export async function addExternalCert(venue: Venue, manager: Staff, input: { staffId: string; course: string; passedOn: string; expiresOn?: string | null }) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.passedOn)) throw new SafetyError("Enter the date it was passed");
  if (input.expiresOn && !/^\d{4}-\d{2}-\d{2}$/.test(input.expiresOn)) throw new SafetyError("Enter a valid expiry date");
  if (!input.course?.trim()) throw new SafetyError("Name the certificate");
  return withTenant(venue.tenantId, async (tx) => {
    const [s] = await tx.select().from(t.staffUser).where(and(eq(t.staffUser.id, input.staffId), eq(t.staffUser.venueId, venue.id)));
    if (!s) throw new SafetyError("Choose a staff member");
    return (await tx.insert(t.trainingRecord).values({ tenantId: venue.tenantId, venueId: venue.id, staffId: s.id, course: input.course.trim().slice(0, 60), source: "external", passedOn: input.passedOn, expiresOn: input.expiresOn || null, recordedBy: manager.id }).returning())[0];
  });
}

export interface MatrixCell { status: CertStatus; passedOn?: string; expiresOn?: string | null; score?: number | null }

/** Every staff member against every Complete course, plus their other certificates. Latest record wins. */
export async function trainingMatrix(venue: Venue, now = new Date()) {
  const day = today(venue, now);
  const [staff, records] = await withTenant(venue.tenantId, (tx) =>
    Promise.all([
      tx.select({ id: t.staffUser.id, name: t.staffUser.name }).from(t.staffUser).where(eq(t.staffUser.venueId, venue.id)).orderBy(asc(t.staffUser.name)),
      tx.select().from(t.trainingRecord).where(eq(t.trainingRecord.venueId, venue.id)).orderBy(desc(t.trainingRecord.passedOn), desc(t.trainingRecord.createdAt)),
    ]),
  );
  const rows = staff.map((s) => {
    const mine = records.filter((r) => r.staffId === s.id);
    const latest = new Map<string, (typeof mine)[number]>();
    for (const r of mine) if (!latest.has(r.course)) latest.set(r.course, r);
    const courses = Object.fromEntries((Object.keys(COURSES) as CourseKey[]).map((k) => {
      const r = latest.get(k);
      return [k, r ? { status: certStatus(r.expiresOn, day), passedOn: r.passedOn, expiresOn: r.expiresOn, score: r.score } : { status: "missing" as const }];
    })) as Record<CourseKey, MatrixCell>;
    const other = [...latest.values()].filter((r) => r.source === "external").map((r) => ({ course: r.course, passedOn: r.passedOn, expiresOn: r.expiresOn, status: certStatus(r.expiresOn, day) }));
    return { ...s, courses, other };
  });
  const cells = rows.flatMap((r) => [...Object.values(r.courses), ...r.other]);
  return { rows, expired: cells.filter((c) => c.status === "expired").length, expiring: cells.filter((c) => c.status === "expiring").length, missing: cells.filter((c) => c.status === "missing").length };
}

// ---------------------------------------------------------------- fire and health and safety register

/** Records a test, drill or service visit. Anyone on the team can; a failure needs what was done. */
export async function logRegister(venue: Venue, staff: Staff, input: { kind: string; ok: boolean; date?: string; seconds?: number | null; note?: string; action?: string }) {
  const kind = checkRegister(input.kind, input);
  const date = input.date && /^\d{4}-\d{2}-\d{2}$/.test(input.date) && input.date <= today(venue) ? input.date : today(venue);
  return withTenant(venue.tenantId, async (tx) => (await tx.insert(t.safetyRegister).values({ tenantId: venue.tenantId, venueId: venue.id, kind, date, ok: input.ok, seconds: kind === "drill" ? Math.round(Number(input.seconds)) : null, note: String(input.note ?? "").trim().slice(0, 120), action: input.action?.trim().slice(0, 300) || null, staffId: staff.id }).returning())[0]);
}

/** The register: each check's last date and next due date, recent entries, and who the fire wardens are. */
export async function safetyRegisterView(venue: Venue, now = new Date()) {
  const day = today(venue, now);
  const [rows, m] = await Promise.all([
    withTenant(venue.tenantId, (tx) =>
      tx.select({ r: t.safetyRegister, by: t.staffUser.name }).from(t.safetyRegister).leftJoin(t.staffUser, eq(t.staffUser.id, t.safetyRegister.staffId)).where(eq(t.safetyRegister.venueId, venue.id)).orderBy(desc(t.safetyRegister.date), desc(t.safetyRegister.createdAt)).limit(200),
    ),
    trainingMatrix(venue, now),
  ]);
  const last: Partial<Record<RegisterKind, string>> = {};
  for (const { r } of rows) if (r.kind in REGISTER && !last[r.kind as RegisterKind]) last[r.kind as RegisterKind] = r.date;
  const wardens = m.rows.filter((s) => s.other.some((o) => /fire warden/i.test(o.course) && o.status !== "expired")).map((s) => s.name);
  return { due: registerDue(last, day), recent: rows.slice(0, 20), started: rows.length > 0, wardens, assembly: venue.fireAssembly };
}

export async function setFireAssembly(venue: Venue, place: string) {
  await withTenant(venue.tenantId, (tx) => tx.update(t.venue).set({ fireAssembly: place.trim().slice(0, 120) }).where(eq(t.venue.id, venue.id)));
}

/** For the hourly health job. Food safety stays quiet until a check point exists; the register until its first entry. */
export async function safetyHealth(venue: Venue, now = new Date()) {
  const pts = await points(venue);
  const m = await trainingMatrix(venue, now);
  const reg = await safetyRegisterView(venue, now);
  const fire = reg.started ? registerAlerts(venue.slug, reg.due) : [];
  if (!pts.length) return [...safetyAlerts(venue.slug, { missed: [], outOfRange: 0 }, m), ...fire];
  const y = dayBefore(today(venue, now));
  const logs = (await logsBetween(venue, y, y)).map((l) => l.log);
  return [...safetyAlerts(venue.slug, { missed: dueToday(pts, logs).map((d) => d.label), outOfRange: logs.filter((l) => !l.ok && l.pointId).length }, m), ...fire];
}
