// People: hiring, contracts, right to work, leave and the team noticeboard. Rules live in @round/core (people.ts).
import { addMonths, APPLICANT_RETENTION_DAYS, contractText, COURSES, eachDay, HIRE_STAGES, holidayEarned, LEAVE_KINDS, leaveDays, localDate, onboardingSteps, PeopleError, POST_KINDS, RIGHT_TO_WORK, RTW_EXPIRES, SICK_PAY_DAYS, type AlertSpec, type ContractTerms, type HireStage, type LeaveKind, type PostKind, type RightToWork } from "@round/core";
import { and, asc, desc, eq, gte, inArray, isNotNull, lt, ne, or, sql } from "drizzle-orm";
import { addTeamMember } from "./admin";
import { systemDb, withTenant } from "./index";
import { sopsLeft } from "./knowhow";
import { trainingMatrix } from "./safety";
import * as t from "./schema";
import type { Staff, Venue } from "./services";

const today = (venue: Venue, now = new Date()) => localDate(now, venue.timezone);
const clean = (v: unknown, n: number) => String(v ?? "").trim().slice(0, n);

// ---------------------------------------------------------------- hiring

export async function savePost(venue: Venue, input: { title: string; hours?: string; pay?: string; about?: string }) {
  if (!clean(input.title, 80)) throw new PeopleError("Give the job a title, e.g. Bar staff (weekends)");
  return withTenant(venue.tenantId, async (tx) => (await tx.insert(t.jobPost).values({ tenantId: venue.tenantId, venueId: venue.id, title: clean(input.title, 80), hours: clean(input.hours, 80), pay: clean(input.pay, 80), about: clean(input.about, 2000) }).returning())[0]);
}

export async function setPostOpen(venue: Venue, id: string, open: boolean) {
  await withTenant(venue.tenantId, (tx) => tx.update(t.jobPost).set({ open }).where(and(eq(t.jobPost.id, id), eq(t.jobPost.venueId, venue.id))));
}

export async function jobPosts(venue: Venue, openOnly = false) {
  return withTenant(venue.tenantId, (tx) => tx.select().from(t.jobPost).where(and(eq(t.jobPost.venueId, venue.id), openOnly ? eq(t.jobPost.open, true) : undefined)).orderBy(desc(t.jobPost.createdAt)));
}

/** From the public jobs page. Consent to keep the details for 6 months is required. */
export async function applyForJob(venue: Venue, input: { postId: string; name: string; email: string; phone: string; availability?: string; note?: string; consent: boolean }) {
  if (!input.consent) throw new PeopleError("Tick the box so we can keep your details while we hire");
  const name = clean(input.name, 80), email = clean(input.email, 120).toLowerCase(), phone = clean(input.phone, 30);
  if (!name || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || phone.replace(/\D/g, "").length < 7) throw new PeopleError("Add your name, email and phone number");
  return withTenant(venue.tenantId, async (tx) => {
    const [p] = await tx.select().from(t.jobPost).where(and(eq(t.jobPost.id, input.postId), eq(t.jobPost.venueId, venue.id), eq(t.jobPost.open, true)));
    if (!p) throw new PeopleError("That job has closed");
    return (await tx.insert(t.jobApplication).values({ tenantId: venue.tenantId, venueId: venue.id, postId: p.id, name, email, phone, availability: clean(input.availability, 300), note: clean(input.note, 2000) }).returning())[0];
  });
}

export async function applications(venue: Venue) {
  return withTenant(venue.tenantId, (tx) =>
    tx.select({ a: t.jobApplication, post: t.jobPost.title }).from(t.jobApplication).innerJoin(t.jobPost, eq(t.jobPost.id, t.jobApplication.postId)).where(eq(t.jobApplication.venueId, venue.id)).orderBy(desc(t.jobApplication.createdAt)),
  );
}

export async function setStage(venue: Venue, id: string, stage: HireStage) {
  if (!HIRE_STAGES.includes(stage) || stage === "hired") throw new PeopleError("Use Hire to take someone on");
  await withTenant(venue.tenantId, (tx) => tx.update(t.jobApplication).set({ stage, updatedAt: new Date() }).where(and(eq(t.jobApplication.id, id), eq(t.jobApplication.venueId, venue.id), ne(t.jobApplication.stage, "hired"))));
}

/** Takes an applicant on: a staff account (invited by email by the caller) linked to the application. */
export async function hire(venue: Venue, manager: Staff, id: string) {
  const [app] = await withTenant(venue.tenantId, (tx) => tx.select().from(t.jobApplication).where(and(eq(t.jobApplication.id, id), eq(t.jobApplication.venueId, venue.id))));
  if (!app) throw new PeopleError("Application not found");
  if (app.stage === "hired") throw new PeopleError("Already hired");
  const added = await addTeamMember(venue, manager, { name: app.name, email: app.email, role: "staff" });
  await withTenant(venue.tenantId, (tx) => tx.update(t.jobApplication).set({ stage: "hired", staffId: added.staffId, updatedAt: new Date() }).where(eq(t.jobApplication.id, app.id)));
  return added;
}

/** Nightly: applicants not hired are deleted 6 months after their last update. */
export async function pruneApplicants(now = new Date()) {
  const cut = new Date(now.getTime() - APPLICANT_RETENTION_DAYS * 86_400_000);
  return (await systemDb().delete(t.jobApplication).where(and(ne(t.jobApplication.stage, "hired"), lt(t.jobApplication.updatedAt, cut))).returning({ id: t.jobApplication.id })).length;
}

// ---------------------------------------------------------------- contracts and HR facts

async function staffOf(venue: Venue, staffId: string) {
  const [s] = await withTenant(venue.tenantId, (tx) => tx.select().from(t.staffUser).where(and(eq(t.staffUser.id, staffId), eq(t.staffUser.venueId, venue.id))));
  if (!s) throw new PeopleError("Choose a staff member");
  return s;
}

export async function issueContract(venue: Venue, manager: Staff, staffId: string, input: Omit<ContractTerms, "employer" | "employee" | "sundayPremium">) {
  const s = await staffOf(venue, staffId);
  const terms: ContractTerms = { ...input, employer: venue.name, employee: s.name, sundayPremium: venue.sundayPremiumPct ? `${venue.sundayPremiumPct}% premium on hours worked on Sunday` : "a reasonable allowance, shown on the payslip" };
  const text = contractText(terms);
  return withTenant(venue.tenantId, async (tx) => {
    await tx.update(t.staffUser).set({ hourlyRateCents: input.hourlyRateCents }).where(eq(t.staffUser.id, s.id));
    return (await tx.insert(t.staffContract).values({ tenantId: venue.tenantId, venueId: venue.id, staffId: s.id, terms, text, issuedBy: manager.id }).returning())[0];
  });
}

export async function latestContract(venue: Venue, staffId: string) {
  const [c] = await withTenant(venue.tenantId, (tx) => tx.select().from(t.staffContract).where(and(eq(t.staffContract.venueId, venue.id), eq(t.staffContract.staffId, staffId))).orderBy(desc(t.staffContract.issuedAt)).limit(1));
  return c ?? null;
}

/** Signed by typing your full name as it appears on the contract. */
export async function signContract(venue: Venue, staff: Staff, id: string, typedName: string) {
  const norm = (v: string) => v.trim().toLowerCase().replace(/\s+/g, " ");
  if (norm(typedName) !== norm(staff.name)) throw new PeopleError(`Type your full name exactly: ${staff.name}`);
  const [c] = await withTenant(venue.tenantId, (tx) => tx.update(t.staffContract).set({ signedName: typedName.trim(), signedAt: new Date() }).where(and(eq(t.staffContract.id, id), eq(t.staffContract.staffId, staff.id), sql`${t.staffContract.signedAt} is null`)).returning());
  if (!c) throw new PeopleError("Nothing to sign");
  return c;
}

/** Right to work: the kind of permission and its expiry, checked by a manager. Never documents or numbers. */
export async function setRightToWork(venue: Venue, manager: Staff, staffId: string, rtw: RightToWork, expires: string | null) {
  if (!(rtw in RIGHT_TO_WORK)) throw new PeopleError("Choose the kind of permission");
  if (RTW_EXPIRES.includes(rtw) && !/^\d{4}-\d{2}-\d{2}$/.test(expires ?? "")) throw new PeopleError("This permission expires: enter the date on it");
  const s = await staffOf(venue, staffId);
  const v = { rightToWork: rtw, rtwExpires: RTW_EXPIRES.includes(rtw) ? expires : null, rtwCheckedBy: manager.id, updatedAt: new Date() };
  await withTenant(venue.tenantId, (tx) => tx.insert(t.staffHr).values({ staffId: s.id, tenantId: venue.tenantId, venueId: venue.id, ...v }).onConflictDoUpdate({ target: t.staffHr.staffId, set: v }));
}

export async function setEmergencyContact(venue: Venue, staff: Staff, contact: string) {
  const v = { emergencyContact: clean(contact, 120) || null, updatedAt: new Date() };
  await withTenant(venue.tenantId, (tx) => tx.insert(t.staffHr).values({ staffId: staff.id, tenantId: venue.tenantId, venueId: venue.id, ...v }).onConflictDoUpdate({ target: t.staffHr.staffId, set: v }));
}

// ---------------------------------------------------------------- leave

export async function requestLeave(venue: Venue, staff: Staff, input: { kind: LeaveKind; from: string; to: string; note?: string }) {
  if (!(input.kind in LEAVE_KINDS)) throw new PeopleError("Choose the kind of leave");
  const days = leaveDays(input.from, input.to);
  if (input.kind !== "sick" && input.from < today(venue)) throw new PeopleError("Holidays are booked ahead: pick dates from today on");
  return withTenant(venue.tenantId, async (tx) => (await tx.insert(t.leaveRequest).values({ tenantId: venue.tenantId, venueId: venue.id, staffId: staff.id, kind: input.kind, fromDate: input.from, toDate: input.to, days, note: clean(input.note, 300) }).returning())[0]);
}

/** Approving marks the days unavailable on the rota (so rota checks warn about shifts on them). */
export async function decideLeave(venue: Venue, manager: Staff, id: string, approve: boolean) {
  return withTenant(venue.tenantId, async (tx) => {
    const [r] = await tx.update(t.leaveRequest).set({ status: approve ? "approved" : "declined", decidedBy: manager.id, decidedAt: new Date() }).where(and(eq(t.leaveRequest.id, id), eq(t.leaveRequest.venueId, venue.id), eq(t.leaveRequest.status, "pending"))).returning();
    if (!r) throw new PeopleError("Already decided");
    if (approve)
      for (const date of eachDay(r.fromDate, r.toDate))
        await tx.insert(t.staffUnavailable).values({ tenantId: venue.tenantId, venueId: venue.id, staffId: r.staffId, date, note: LEAVE_KINDS[r.kind].split(" (")[0] }).onConflictDoNothing();
    return r;
  });
}

/** Cancels your own request; approved days come off the rota block again. */
export async function cancelLeave(venue: Venue, staff: Staff, id: string) {
  return withTenant(venue.tenantId, async (tx) => {
    const [r] = await tx.update(t.leaveRequest).set({ status: "cancelled" }).where(and(eq(t.leaveRequest.id, id), eq(t.leaveRequest.staffId, staff.id), inArray(t.leaveRequest.status, ["pending", "approved"]))).returning();
    if (!r) throw new PeopleError("Nothing to cancel");
    const note = LEAVE_KINDS[r.kind].split(" (")[0];
    for (const date of eachDay(r.fromDate, r.toDate)) await tx.delete(t.staffUnavailable).where(and(eq(t.staffUnavailable.staffId, staff.id), eq(t.staffUnavailable.date, date), eq(t.staffUnavailable.note, note)));
    return r;
  });
}

/** This leave year (calendar year): holiday hours earned from clock-ins, days booked, sick days used. */
export async function leaveSummary(venue: Venue, staffId: string, now = new Date()) {
  const year = today(venue, now).slice(0, 4), jan1 = new Date(`${year}-01-01T00:00:00Z`);
  return withTenant(venue.tenantId, async (tx) => {
    const [w] = await tx
      .select({ m: sql<number>`coalesce(sum(extract(epoch from (coalesce(${t.staffShift.clockOut}, ${t.staffShift.clockIn}) - ${t.staffShift.clockIn})) / 60 - ${t.staffShift.breakMinutes}), 0)::int` })
      .from(t.staffShift)
      .where(and(eq(t.staffShift.staffId, staffId), eq(t.staffShift.venueId, venue.id), gte(t.staffShift.clockIn, jan1)));
    const reqs = await tx.select().from(t.leaveRequest).where(and(eq(t.leaveRequest.staffId, staffId), eq(t.leaveRequest.venueId, venue.id), gte(t.leaveRequest.fromDate, `${year}-01-01`))).orderBy(desc(t.leaveRequest.fromDate));
    const weeks = (now.getTime() - jan1.getTime()) / (7 * 86_400_000);
    const used = (k: LeaveKind) => reqs.filter((r) => r.kind === k && r.status === "approved").reduce((s, r) => s + r.days, 0);
    return { workedHours: Math.round(w.m / 6) / 10, holidayHoursEarned: holidayEarned(w.m, weeks), annualDaysBooked: used("annual"), sickDaysUsed: used("sick"), sickPayDaysLeft: Math.max(0, SICK_PAY_DAYS - used("sick")), requests: reqs };
  });
}

export async function pendingLeave(venue: Venue) {
  return withTenant(venue.tenantId, (tx) =>
    tx.select({ r: t.leaveRequest, name: t.staffUser.name }).from(t.leaveRequest).innerJoin(t.staffUser, eq(t.staffUser.id, t.leaveRequest.staffId)).where(and(eq(t.leaveRequest.venueId, venue.id), eq(t.leaveRequest.status, "pending"))).orderBy(asc(t.leaveRequest.fromDate)),
  );
}

// ---------------------------------------------------------------- noticeboard

/** Managers post notices and must-reads; anyone can give a colleague a shout-out. */
export async function addPost(venue: Venue, staff: Staff, input: { kind: PostKind; title?: string; body: string; toStaffId?: string | null }) {
  if (!(input.kind in POST_KINDS)) throw new PeopleError("Choose notice, must read or shout-out");
  if (input.kind !== "shoutout" && staff.role !== "admin") throw new PeopleError("Only managers post notices");
  const body = clean(input.body, 4000);
  if (!body) throw new PeopleError("Write something");
  let to: string | null = null;
  if (input.kind === "shoutout") {
    if (!input.toStaffId || input.toStaffId === staff.id) throw new PeopleError("Choose who the shout-out is for");
    to = (await staffOf(venue, input.toStaffId)).id;
  }
  return withTenant(venue.tenantId, async (tx) => (await tx.insert(t.teamPost).values({ tenantId: venue.tenantId, venueId: venue.id, authorId: staff.id, kind: input.kind, toStaffId: to, title: clean(input.title, 120), body }).returning())[0]);
}

export async function markRead(venue: Venue, staff: Staff, postId: string) {
  await withTenant(venue.tenantId, async (tx) => {
    const [p] = await tx.select().from(t.teamPost).where(and(eq(t.teamPost.id, postId), eq(t.teamPost.venueId, venue.id)));
    if (!p) throw new PeopleError("Not found");
    await tx.insert(t.teamPostRead).values({ postId: p.id, staffId: staff.id, tenantId: venue.tenantId }).onConflictDoNothing();
  });
}

export async function deletePost(venue: Venue, id: string) {
  await withTenant(venue.tenantId, (tx) => tx.delete(t.teamPost).where(and(eq(t.teamPost.id, id), eq(t.teamPost.venueId, venue.id))));
}

/** The last 50 posts, with whether this person has read each and, for must-reads, how many of the team have. */
export async function board(venue: Venue, staffId: string) {
  return withTenant(venue.tenantId, async (tx) => {
    const team = await tx.select({ id: t.staffUser.id, name: t.staffUser.name }).from(t.staffUser).where(eq(t.staffUser.venueId, venue.id)).orderBy(asc(t.staffUser.name));
    const posts = await tx.select().from(t.teamPost).where(eq(t.teamPost.venueId, venue.id)).orderBy(desc(t.teamPost.createdAt)).limit(50);
    const reads = posts.length ? await tx.select().from(t.teamPostRead).where(inArray(t.teamPostRead.postId, posts.map((p) => p.id))) : [];
    const name = (id: string | null) => team.find((s) => s.id === id)?.name ?? "";
    return {
      team,
      posts: posts.map((p) => ({ ...p, author: name(p.authorId), to: name(p.toStaffId), read: reads.some((r) => r.postId === p.id && r.staffId === staffId), readBy: reads.filter((r) => r.postId === p.id).length })),
    };
  });
}

// ---------------------------------------------------------------- overview and alerts

/** Each person's onboarding, right to work and leave, for the manager. */
export async function peopleOverview(venue: Venue, now = new Date()) {
  const day = today(venue, now);
  const [matrix, rows] = await Promise.all([
    trainingMatrix(venue, now),
    withTenant(venue.tenantId, async (tx) => {
      const staff = await tx.select({ id: t.staffUser.id, name: t.staffUser.name, email: t.staffUser.email, role: t.staffUser.role, rate: t.staffUser.hourlyRateCents }).from(t.staffUser).where(eq(t.staffUser.venueId, venue.id)).orderBy(asc(t.staffUser.name));
      const hr = await tx.select().from(t.staffHr).where(eq(t.staffHr.venueId, venue.id));
      const contracts = await tx.select({ staffId: t.staffContract.staffId, signedAt: t.staffContract.signedAt, issuedAt: t.staffContract.issuedAt, terms: t.staffContract.terms }).from(t.staffContract).where(eq(t.staffContract.venueId, venue.id)).orderBy(desc(t.staffContract.issuedAt));
      const pay = await tx.select({ staffId: t.employeePay.staffId, iban: t.employeePay.ibanLast4 }).from(t.employeePay).where(eq(t.employeePay.venueId, venue.id));
      const mustRead = await tx.select({ id: t.teamPost.id }).from(t.teamPost).where(and(eq(t.teamPost.venueId, venue.id), eq(t.teamPost.kind, "must_read")));
      const reads = mustRead.length ? await tx.select().from(t.teamPostRead).where(inArray(t.teamPostRead.postId, mustRead.map((m) => m.id))) : [];
      return staff.map((s) => {
        const h = hr.find((x) => x.staffId === s.id), c = contracts.find((x) => x.staffId === s.id);
        return { ...s, hr: h ?? null, contract: c ?? null, payrollReady: pay.some((p) => p.staffId === s.id && p.iban), mustReadLeft: mustRead.filter((m) => !reads.some((r) => r.postId === m.id && r.staffId === s.id)).length };
      });
    }),
  ]);
  // Must-read SOPs count with the noticeboard's must-reads.
  const sopLeft = new Map(await Promise.all(rows.map(async (r) => [r.id, await sopsLeft(venue, r.id)] as const)));
  return rows.map((r) => {
    r.mustReadLeft += sopLeft.get(r.id) ?? 0;
    const tm = matrix.rows.find((m) => m.id === r.id);
    const coursesLeft = tm ? (Object.keys(COURSES) as (keyof typeof COURSES)[]).filter((k) => tm.courses[k].status !== "valid" && tm.courses[k].status !== "expiring").length : 3;
    const rtwOk = !!r.hr?.rightToWork && (!r.hr.rtwExpires || r.hr.rtwExpires >= day);
    const steps = onboardingSteps({ contractSigned: !!r.contract?.signedAt, rightToWork: rtwOk, mustReadLeft: r.mustReadLeft, coursesLeft, payrollReady: r.payrollReady });
    const rtwSoon = !!r.hr?.rtwExpires && r.hr.rtwExpires <= addMonths(day, 1);
    return { ...r, steps, todo: steps.filter((s) => !s.done).length, rtwSoon };
  });
}

/** For the hourly health job: right-to-work permissions expiring within a month or already expired. */
export async function peopleHealth(venue: Venue, now = new Date()): Promise<AlertSpec[]> {
  const day = today(venue, now);
  const rows = await withTenant(venue.tenantId, (tx) =>
    tx.select({ name: t.staffUser.name, exp: t.staffHr.rtwExpires }).from(t.staffHr).innerJoin(t.staffUser, eq(t.staffUser.id, t.staffHr.staffId)).where(and(eq(t.staffHr.venueId, venue.id), isNotNull(t.staffHr.rtwExpires), or(lt(t.staffHr.rtwExpires, addMonths(day, 1)), eq(t.staffHr.rtwExpires, addMonths(day, 1))))),
  );
  if (!rows.length) return [];
  return [{ key: "people:rtw", severity: rows.some((r) => r.exp! < day) ? "error" : "warn", title: "Right to work expiring", detail: rows.map((r) => `${r.name}: ${r.exp}`).join(", "), href: `/office/${venue.slug}/people` }];
}
