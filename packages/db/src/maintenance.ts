// Maintenance: photo tasks by location, QR reporting, contractor links, planned jobs and reports.
// Rules live in @round/core (maintenance.ts).
import { createHash, randomBytes } from "node:crypto";
import { EVERY, FIX_STATUS, fixAlerts, FixError, fixStats, localDate, locationCode, nextDue, parsePhoto, PRIORITIES, shouldCreate, STARTER_PLANS, type Every, type FixStatus, type Priority, type TaskFacts } from "@round/core";
import { and, asc, desc, eq, gt, inArray, isNotNull, lt, ne, sql } from "drizzle-orm";
import { systemDb, withTenant } from "./index";
import * as t from "./schema";
import type { Staff, Venue } from "./services";

const today = (venue: Venue, now = new Date()) => localDate(now, venue.timezone);
const clean = (v: unknown, n: number) => String(v ?? "").trim().slice(0, n);
const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const CONTRACTOR_LINK_DAYS = 14;

// ---------------------------------------------------------------- locations

export async function addLocation(venue: Venue, name: string) {
  if (!clean(name, 60)) throw new FixError("Name the place, e.g. Gents, Cellar, Room 4");
  return withTenant(venue.tenantId, async (tx) => {
    for (let i = 0; i < 5; i++) {
      const [row] = await tx.insert(t.fixLocation).values({ tenantId: venue.tenantId, venueId: venue.id, name: clean(name, 60), code: locationCode() }).onConflictDoNothing().returning();
      if (row) return row;
    }
    throw new FixError("Try again");
  });
}

export async function removeLocation(venue: Venue, id: string) {
  await withTenant(venue.tenantId, (tx) => tx.update(t.fixLocation).set({ active: false }).where(and(eq(t.fixLocation.id, id), eq(t.fixLocation.venueId, venue.id))));
}

export async function locations(venue: Venue) {
  return withTenant(venue.tenantId, (tx) => tx.select().from(t.fixLocation).where(and(eq(t.fixLocation.venueId, venue.id), eq(t.fixLocation.active, true))).orderBy(asc(t.fixLocation.name)));
}

export async function locationByCode(venue: Venue, code: string) {
  const [l] = await withTenant(venue.tenantId, (tx) => tx.select().from(t.fixLocation).where(and(eq(t.fixLocation.venueId, venue.id), eq(t.fixLocation.code, code), eq(t.fixLocation.active, true))));
  return l ?? null;
}

// ---------------------------------------------------------------- tasks

async function savePhoto(tx: Parameters<Parameters<typeof withTenant>[1]>[0], venue: Venue, taskId: string, kind: "before" | "after", dataUrl?: string | null) {
  const p = parsePhoto(dataUrl);
  if (p) await tx.insert(t.fixPhoto).values({ tenantId: venue.tenantId, venueId: venue.id, taskId, kind, mime: p.mime, data: p.data });
  return !!p;
}

/** Snap it, tag it: a staff member, or anyone with the location's QR code (reporterName), reports a fault. */
export async function reportTask(venue: Venue, by: { staff?: Staff; name?: string }, input: { locationId?: string | null; title: string; note?: string; priority?: Priority; photo?: string | null }) {
  const title = clean(input.title, 120);
  if (!title) throw new FixError("Say what's wrong, e.g. Tap dripping in the Gents");
  const priority: Priority = input.priority && input.priority in PRIORITIES ? input.priority : "normal";
  return withTenant(venue.tenantId, async (tx) => {
    let locationId: string | null = null;
    if (input.locationId) {
      const [l] = await tx.select().from(t.fixLocation).where(and(eq(t.fixLocation.id, input.locationId), eq(t.fixLocation.venueId, venue.id)));
      if (!l) throw new FixError("Choose where it is");
      locationId = l.id;
    }
    const [task] = await tx.insert(t.fixTask).values({ tenantId: venue.tenantId, venueId: venue.id, locationId, title, note: clean(input.note, 1000), priority, reportedBy: by.staff?.id ?? null, reporterName: by.staff ? "" : clean(by.name, 60) || "Guest" }).returning();
    await savePhoto(tx, venue, task.id, "before", input.photo);
    return task;
  });
}

/** Assign, re-prioritise or move along. Managers do anything; staff can pick up and progress tasks. */
export async function updateTask(venue: Venue, staff: Staff, id: string, input: { status?: FixStatus; priority?: Priority; assignedTo?: string | null; contractor?: string }) {
  return withTenant(venue.tenantId, async (tx) => {
    const set: Partial<typeof t.fixTask.$inferInsert> = { updatedAt: new Date() };
    const [ext] = await tx.select({ e: t.fixTask.externalId }).from(t.fixTask).where(and(eq(t.fixTask.id, id), eq(t.fixTask.venueId, venue.id)));
    if (ext?.e && (input.status || input.priority)) throw new FixError("This task comes from Snapfix: change it in Snapfix and it updates here");
    if (input.status) {
      if (!(input.status in FIX_STATUS) || input.status === "done") throw new FixError("Use Done to close a task");
      set.status = input.status;
    }
    if (input.priority) {
      if (!(input.priority in PRIORITIES)) throw new FixError("Choose a priority");
      set.priority = input.priority;
    }
    if (input.assignedTo !== undefined) {
      if (input.assignedTo) {
        const [s] = await tx.select().from(t.staffUser).where(and(eq(t.staffUser.id, input.assignedTo), eq(t.staffUser.venueId, venue.id)));
        if (!s) throw new FixError("Choose someone on the team");
      }
      set.assignedTo = input.assignedTo || null;
    }
    if (input.contractor !== undefined) set.contractor = clean(input.contractor, 80);
    const [row] = await tx.update(t.fixTask).set(set).where(and(eq(t.fixTask.id, id), eq(t.fixTask.venueId, venue.id), ne(t.fixTask.status, "done"))).returning();
    if (!row) throw new FixError("That task is closed");
    return row;
  });
}

async function close(tx: Parameters<Parameters<typeof withTenant>[1]>[0], venue: Venue, task: typeof t.fixTask.$inferSelect, by: string, input: { note?: string; photo?: string | null }) {
  const note = clean(input.note, 1000);
  if (task.planId) {
    const [plan] = await tx.select().from(t.fixPlan).where(eq(t.fixPlan.id, task.planId));
    if (plan?.proof && !note && !input.photo) throw new FixError("This job needs proof: add a photo or a note (e.g. the certificate number and who did it)");
  }
  await savePhoto(tx, venue, task.id, "after", input.photo);
  const [row] = await tx.update(t.fixTask).set({ status: "done", doneAt: new Date(), doneBy: by, doneNote: note, contractorTokenHash: null, updatedAt: new Date() }).where(and(eq(t.fixTask.id, task.id), ne(t.fixTask.status, "done"))).returning();
  if (!row) throw new FixError("Already done");
  return row;
}

/** Done, with an optional after photo (required, or a note, for planned jobs that need proof). */
export async function completeTask(venue: Venue, staff: Staff, id: string, input: { note?: string; photo?: string | null }) {
  return withTenant(venue.tenantId, async (tx) => {
    const [task] = await tx.select().from(t.fixTask).where(and(eq(t.fixTask.id, id), eq(t.fixTask.venueId, venue.id)));
    if (!task) throw new FixError("Task not found");
    if (task.externalId) throw new FixError("This task comes from Snapfix: close it in Snapfix and it updates here");
    return close(tx, venue, task, staff.name, input);
  });
}

/** A link a contractor uses to see the job and mark it done, no account needed. Valid 14 days, until done. */
export async function contractorLink(venue: Venue, id: string, contractor: string) {
  const name = clean(contractor, 80);
  if (!name) throw new FixError("Name the contractor");
  const token = randomBytes(18).toString("base64url");
  const [row] = await withTenant(venue.tenantId, (tx) => tx.update(t.fixTask).set({ contractor: name, contractorTokenHash: sha(token), contractorTokenExpires: new Date(Date.now() + CONTRACTOR_LINK_DAYS * 86_400_000), updatedAt: new Date() }).where(and(eq(t.fixTask.id, id), eq(t.fixTask.venueId, venue.id), ne(t.fixTask.status, "done"))).returning());
  if (!row) throw new FixError("That task is closed");
  return token;
}

export async function taskByToken(token: string) {
  const [row] = await systemDb()
    .select({ task: t.fixTask, location: t.fixLocation.name, venueName: t.venue.name, slug: t.venue.slug })
    .from(t.fixTask)
    .innerJoin(t.venue, eq(t.venue.id, t.fixTask.venueId))
    .leftJoin(t.fixLocation, eq(t.fixLocation.id, t.fixTask.locationId))
    .where(and(eq(t.fixTask.contractorTokenHash, sha(token)), gt(t.fixTask.contractorTokenExpires, new Date())));
  if (!row) return null;
  const photos = await systemDb().select({ id: t.fixPhoto.id, kind: t.fixPhoto.kind }).from(t.fixPhoto).where(eq(t.fixPhoto.taskId, row.task.id));
  return { ...row, photos };
}

export async function contractorDone(venue: Venue, token: string, input: { note?: string; photo?: string | null }) {
  return withTenant(venue.tenantId, async (tx) => {
    const [task] = await tx.select().from(t.fixTask).where(and(eq(t.fixTask.contractorTokenHash, sha(token)), eq(t.fixTask.venueId, venue.id), gt(t.fixTask.contractorTokenExpires, new Date())));
    if (!task) throw new FixError("This link has expired or the job is closed");
    return close(tx, venue, task, task.contractor || "Contractor", input);
  });
}

/** A photo, for the venue's own staff or (with the task's live token) the contractor. */
export async function photo(venue: Venue | null, id: string, token?: string | null) {
  const db = systemDb();
  const [p] = await db.select({ p: t.fixPhoto, task: t.fixTask }).from(t.fixPhoto).innerJoin(t.fixTask, eq(t.fixTask.id, t.fixPhoto.taskId)).where(eq(t.fixPhoto.id, id));
  if (!p) return null;
  if (venue && p.p.venueId === venue.id) return p.p;
  if (token && p.task.contractorTokenHash === sha(token) && p.task.contractorTokenExpires && p.task.contractorTokenExpires > new Date()) return p.p;
  return null;
}

export async function tasks(venue: Venue, opts: { done?: boolean } = {}) {
  await syncPlans(venue);
  return withTenant(venue.tenantId, async (tx) => {
    const rows = await tx
      .select({ task: t.fixTask, location: t.fixLocation.name, assignee: t.staffUser.name })
      .from(t.fixTask)
      .leftJoin(t.fixLocation, eq(t.fixLocation.id, t.fixTask.locationId))
      .leftJoin(t.staffUser, eq(t.staffUser.id, t.fixTask.assignedTo))
      .where(and(eq(t.fixTask.venueId, venue.id), opts.done ? eq(t.fixTask.status, "done") : ne(t.fixTask.status, "done")))
      .orderBy(opts.done ? desc(t.fixTask.doneAt) : sql`case ${t.fixTask.priority} when 'urgent' then 0 when 'normal' then 1 else 2 end`, asc(t.fixTask.dueOn), desc(t.fixTask.createdAt))
      .limit(opts.done ? 50 : 200);
    const photos = rows.length ? await tx.select({ id: t.fixPhoto.id, taskId: t.fixPhoto.taskId, kind: t.fixPhoto.kind }).from(t.fixPhoto).where(inArray(t.fixPhoto.taskId, rows.map((r) => r.task.id))) : [];
    return rows.map((r) => ({ ...r, photos: photos.filter((p) => p.taskId === r.task.id) }));
  });
}

// ---------------------------------------------------------------- planned maintenance

export async function addPlan(venue: Venue, input: { title: string; every: Every; startOn: string; locationId?: string | null; proof?: boolean; contractor?: string }) {
  if (!clean(input.title, 120)) throw new FixError("Name the job");
  if (!(input.every in EVERY)) throw new FixError("Choose how often");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.startOn)) throw new FixError("Choose when it's first due");
  const [row] = await withTenant(venue.tenantId, (tx) => tx.insert(t.fixPlan).values({ tenantId: venue.tenantId, venueId: venue.id, title: clean(input.title, 120), every: input.every, startOn: input.startOn, locationId: input.locationId || null, proof: !!input.proof, contractor: clean(input.contractor, 80) }).returning());
  await syncPlans(venue);
  return row;
}

/**
 * The starter list (beer lines, fire alarm, gas, extractor, pest control…). Weekly jobs start today and
 * the rest are spread over the coming weeks, so a new venue isn't handed nine jobs at once.
 */
export async function addStarterPlans(venue: Venue) {
  const d = today(venue), wait = { week: 0, month: 7, quarter: 14, half: 21, year: 28 } as const;
  for (const p of STARTER_PLANS) await addPlan(venue, { ...p, startOn: new Date(Date.parse(d + "T12:00:00Z") + wait[p.every] * 86_400_000).toISOString().slice(0, 10) });
}

export async function removePlan(venue: Venue, id: string) {
  await withTenant(venue.tenantId, async (tx) => {
    await tx.update(t.fixPlan).set({ active: false }).where(and(eq(t.fixPlan.id, id), eq(t.fixPlan.venueId, venue.id)));
    await tx.delete(t.fixTask).where(and(eq(t.fixTask.planId, id), ne(t.fixTask.status, "done")));
  });
}

/**
 * Creates each active plan's next task once it's within a week of due. One task per plan and due date
 * (unique index), and only after the previous one is done, so nothing piles up. Safe to call any time.
 */
export async function syncPlans(venue: Venue, now = new Date()) {
  const day = today(venue, now);
  return withTenant(venue.tenantId, async (tx) => {
    const plans = await tx.select().from(t.fixPlan).where(and(eq(t.fixPlan.venueId, venue.id), eq(t.fixPlan.active, true)));
    let created = 0;
    for (const p of plans) {
      const [last] = await tx.select().from(t.fixTask).where(eq(t.fixTask.planId, p.id)).orderBy(desc(t.fixTask.dueOn)).limit(1);
      if (last && last.status !== "done") continue;
      const due = nextDue(p.startOn, p.every, last?.dueOn ?? null);
      if (!shouldCreate(due, day)) continue;
      const r = await tx.insert(t.fixTask).values({ tenantId: venue.tenantId, venueId: venue.id, locationId: p.locationId, planId: p.id, dueOn: due, title: p.title, priority: "normal", contractor: p.contractor, reporterName: "Planned" }).onConflictDoNothing().returning({ id: t.fixTask.id });
      created += r.length;
    }
    return created;
  });
}

export async function plans(venue: Venue) {
  return withTenant(venue.tenantId, async (tx) => {
    const ps = await tx.select({ plan: t.fixPlan, location: t.fixLocation.name }).from(t.fixPlan).leftJoin(t.fixLocation, eq(t.fixLocation.id, t.fixPlan.locationId)).where(and(eq(t.fixPlan.venueId, venue.id), eq(t.fixPlan.active, true))).orderBy(asc(t.fixPlan.title));
    const last = ps.length ? await tx.select({ planId: t.fixTask.planId, dueOn: t.fixTask.dueOn, status: t.fixTask.status, doneAt: t.fixTask.doneAt }).from(t.fixTask).where(inArray(t.fixTask.planId, ps.map((p) => p.plan.id))).orderBy(desc(t.fixTask.dueOn)) : [];
    return ps.map((p) => {
      const mine = last.filter((l) => l.planId === p.plan.id);
      const lastDone = mine.find((l) => l.status === "done");
      const open = mine.find((l) => l.status !== "done");
      return { ...p, lastDone: lastDone?.doneAt ?? null, nextDue: open?.dueOn ?? nextDue(p.plan.startOn, p.plan.every, lastDone?.dueOn ?? null) };
    });
  });
}

// ---------------------------------------------------------------- track and comply

async function facts(venue: Venue, since: Date): Promise<TaskFacts[]> {
  const rows = await withTenant(venue.tenantId, (tx) =>
    tx.select({ task: t.fixTask, location: t.fixLocation.name }).from(t.fixTask).leftJoin(t.fixLocation, eq(t.fixLocation.id, t.fixTask.locationId)).where(and(eq(t.fixTask.venueId, venue.id), sql`(${t.fixTask.status} <> 'done' or ${t.fixTask.createdAt} >= ${since})`)),
  );
  return rows.map(({ task, location }) => ({ id: task.id, locationId: task.locationId, location: location ?? "No location", priority: task.priority, status: task.status, createdAt: task.createdAt, doneAt: task.doneAt, dueOn: task.dueOn, planId: task.planId }));
}

export async function fixReport(venue: Venue, now = new Date()) {
  return fixStats(await facts(venue, new Date(now.getTime() - 90 * 86_400_000)), today(venue, now), now);
}

export async function fixHealth(venue: Venue, now = new Date()) {
  await syncPlans(venue, now);
  return fixAlerts(venue.slug, await facts(venue, new Date(now.getTime() - 2 * 86_400_000)), today(venue, now), now);
}

/** The maintenance record for an inspector or insurer: every finished task with who, when and the proof note. */
export async function fixCsv(venue: Venue, from: string, to: string) {
  const rows = await withTenant(venue.tenantId, (tx) =>
    tx
      .select({ task: t.fixTask, location: t.fixLocation.name, plan: t.fixPlan.title, photos: sql<number>`(select count(*) from fix_photo p where p.task_id = ${t.fixTask.id})::int` })
      .from(t.fixTask)
      .leftJoin(t.fixLocation, eq(t.fixLocation.id, t.fixTask.locationId))
      .leftJoin(t.fixPlan, eq(t.fixPlan.id, t.fixTask.planId))
      .where(and(eq(t.fixTask.venueId, venue.id), eq(t.fixTask.status, "done"), isNotNull(t.fixTask.doneAt), sql`${t.fixTask.doneAt}::date between ${from}::date and ${to}::date`))
      .orderBy(asc(t.fixTask.doneAt)),
  );
  const q = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  return ["Done,Task,Planned,Due,Location,Priority,Reported,Done by,Note,Photos", ...rows.map(({ task, location, plan, photos }) => [task.doneAt!.toISOString().slice(0, 16).replace("T", " "), task.title, plan ? "yes" : "", task.dueOn, location, task.priority, task.createdAt.toISOString().slice(0, 10), task.doneBy, task.doneNote, photos].map(q).join(","))].join("\n") + "\n";
}

/** Nightly: photos of tasks done more than 18 months ago (the task record stays). */
export async function pruneFixPhotos(now = new Date()) {
  const cut = new Date(now.getTime() - 548 * 86_400_000);
  const old = systemDb().select({ id: t.fixTask.id }).from(t.fixTask).where(and(eq(t.fixTask.status, "done"), lt(t.fixTask.doneAt, cut)));
  return (await systemDb().delete(t.fixPhoto).where(inArray(t.fixPhoto.taskId, old)).returning({ id: t.fixPhoto.id })).length;
}
