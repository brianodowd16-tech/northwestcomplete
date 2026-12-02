// One list of what needs doing, drawn from every module the venue has switched on, so staff and
// managers have a single place to look instead of checking each screen.
import { COURSES, featureOn, localDate, zonedToUtc, type Feature } from "@round/core";
import { and, count, eq, gte, inArray, isNotNull, isNull, lt, ne, or } from "drizzle-orm";
import { withTenant } from "./index";
import { unreadMentions } from "./chat";
import { myRooms, openRequests } from "./rooms";
import { documentsToAcknowledge, functionsToRead } from "./files";
import { latestContract } from "./people";
import { safetyDay, safetyRegisterView, trainingMatrix } from "./safety";
import { board, frontDesk } from "./rooms";
import { dayCloseView, yesterdayOf } from "./dayclose";
import { sopsLeft } from "./knowhow";
import * as t from "./schema";
import type { Staff, Venue } from "./services";

export interface TodoItem { key: string; text: string; count: number; href: string; tone: "error" | "warn" | "info" }

const on = (venue: Venue, f: Feature) => featureOn(venue.features, f);
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** A staff member's list: checks due, jobs with them, things to read and sign, shifts going. */
export async function staffTodo(venue: Venue, staff: Staff, now = new Date()): Promise<TodoItem[]> {
  const s = `/staff/${venue.slug}`, items: TodoItem[] = [];
  const counts = await withTenant(venue.tenantId, async (tx) => {
    const n = async (q: Promise<{ n: number }[]>) => (await q)[0]?.n ?? 0;
    return {
      mine: on(venue, "maintenance") ? await n(tx.select({ n: count() }).from(t.fixTask).where(and(eq(t.fixTask.venueId, venue.id), eq(t.fixTask.assignedTo, staff.id), ne(t.fixTask.status, "done")))) : 0,
      urgent: on(venue, "maintenance") ? await n(tx.select({ n: count() }).from(t.fixTask).where(and(eq(t.fixTask.venueId, venue.id), eq(t.fixTask.priority, "urgent"), ne(t.fixTask.status, "done"), isNull(t.fixTask.assignedTo)))) : 0,
      shifts: on(venue, "rota") ? await n(tx.select({ n: count() }).from(t.shiftOffer).where(and(eq(t.shiftOffer.venueId, venue.id), eq(t.shiftOffer.status, "open"), gte(t.shiftOffer.startsAt, now), or(isNull(t.shiftOffer.fromStaffId), ne(t.shiftOffer.fromStaffId, staff.id))))) : 0,
      complaints: on(venue, "experience") ? await n(tx.select({ n: count() }).from(t.complaint).where(and(eq(t.complaint.venueId, venue.id), eq(t.complaint.status, "open")))) : 0,
      unread: on(venue, "people") ? await (async () => {
        const must = await tx.select({ id: t.teamPost.id }).from(t.teamPost).where(and(eq(t.teamPost.venueId, venue.id), eq(t.teamPost.kind, "must_read")));
        if (!must.length) return 0;
        const read = await tx.select({ id: t.teamPostRead.postId }).from(t.teamPostRead).where(and(eq(t.teamPostRead.staffId, staff.id), inArray(t.teamPostRead.postId, must.map((m) => m.id))));
        return must.length - read.length;
      })() : 0,
    };
  });
  if (on(venue, "safety")) {
    const due = (await safetyDay(venue)).due;
    if (due.length) items.push({ key: "checks", text: `Checks due: ${due.map((d) => d.label).slice(0, 3).join(", ")}${due.length > 3 ? "…" : ""}`, count: due.length, href: `${s}/safety`, tone: "warn" });
    const reg = await safetyRegisterView(venue, now);
    const tests = reg.started ? reg.due.filter((d) => (d.overdue || d.dueOn === localDate(now, venue.timezone)) && ["alarm_test", "lighting_test", "extinguisher_check", "first_aid_kit"].includes(d.kind)) : [];
    if (tests.length) items.push({ key: "register", text: `Safety register: ${tests.map((d) => d.name.split(" (")[0].toLowerCase()).join(", ")}`, count: tests.length, href: `${s}/safety`, tone: tests.some((d) => d.overdue) ? "warn" : "info" });
    const me = (await trainingMatrix(venue, now)).rows.find((r) => r.id === staff.id);
    const left = me ? (Object.keys(COURSES) as (keyof typeof COURSES)[]).filter((k) => me.courses[k].status === "missing" || me.courses[k].status === "expired").length : 0;
    if (left) items.push({ key: "courses", text: `${plural(left, "short course", "short courses")} to do`, count: left, href: `${s}/safety`, tone: "info" });
  }
  if (counts.urgent) items.push({ key: "urgent", text: `${plural(counts.urgent, "urgent repair needs", "urgent repairs need")} someone`, count: counts.urgent, href: `${s}/fix`, tone: "error" });
  if (counts.mine) items.push({ key: "fix", text: `${plural(counts.mine, "job is", "jobs are")} with you`, count: counts.mine, href: `${s}/fix`, tone: "warn" });
  if (counts.complaints) items.push({ key: "complaints", text: `${plural(counts.complaints, "complaint needs", "complaints need")} picking up`, count: counts.complaints, href: `${s}/knowhow`, tone: "warn" });
  if (on(venue, "people")) {
    const c = await latestContract(venue, staff.id);
    if (c && !c.signedAt) items.push({ key: "contract", text: "Your contract is ready to sign", count: 1, href: `${s}/board`, tone: "warn" });
    if (counts.unread) items.push({ key: "notices", text: `${plural(counts.unread, "must-read notice", "must-read notices")}`, count: counts.unread, href: `${s}/board`, tone: "info" });
  }
  if (on(venue, "knowhow")) {
    const n = await sopsLeft(venue, staff.id);
    if (n) items.push({ key: "sops", text: `${plural(n, "SOP", "SOPs")} to read`, count: n, href: `${s}/knowhow`, tone: "info" });
  }
  if (on(venue, "rooms") && venue.kind === "hotel") {
    const mine = (await myRooms(venue, staff)).filter((r) => r.task!.status !== "done" && r.task!.status !== "inspected");
    if (mine.length) items.push({ key: "rooms", text: `${plural(mine.length, "room", "rooms")} to do: ${mine.slice(0, 4).map((r) => r.name).join(", ")}${mine.length > 4 ? "…" : ""}`, count: mine.length, href: `${s}/rooms`, tone: mine.some((r) => r.task!.priority === 0) ? "warn" : "info" });
    const reqs = await openRequests(venue, now);
    if (reqs.length) items.push({ key: "requests", text: `${plural(reqs.length, "guest request", "guest requests")} open${reqs.some((r) => r.late) ? " (some waiting over 30 minutes)" : ""}`, count: reqs.length, href: `${s}/rooms`, tone: reqs.some((r) => r.late) ? "error" : "warn" });
  }
  if (on(venue, "functions")) {
    const fs = await functionsToRead(venue, staff, now);
    if (fs.length) items.push({ key: "functions", text: `Read the function sheet${fs.length > 1 ? "s" : ""}: ${fs.slice(0, 2).map((f) => f.title).join(", ")}${fs.length > 2 ? "…" : ""}`, count: fs.length, href: `${s}/functions`, tone: "warn" });
  }
  if (on(venue, "people")) {
    const n = await documentsToAcknowledge(venue, staff.id);
    if (n) items.push({ key: "docs", text: `${plural(n, "document needs", "documents need")} your acknowledgement`, count: n, href: `${s}/file`, tone: "warn" });
  }
  if (on(venue, "chat")) {
    const n = await unreadMentions(venue, staff);
    if (n) items.push({ key: "chat", text: `${plural(n, "message is", "messages are")} waiting for you in Chat`, count: n, href: `${s}/chat`, tone: "warn" });
  }
  if (counts.shifts) items.push({ key: "shifts", text: `${plural(counts.shifts, "shift is", "shifts are")} up for grabs`, count: counts.shifts, href: `${s}/shifts`, tone: "info" });
  const rank = { error: 0, warn: 1, info: 2 };
  return items.sort((a, b) => rank[a.tone] - rank[b.tone]);
}

/** The decisions only a manager can make, for the briefing's "Needs you" (counts only, no guest data). */
export async function managerTodo(venue: Venue, now = new Date()): Promise<TodoItem[]> {
  const o = `/office/${venue.slug}`;
  const weekAgo = zonedToUtc(`${localDate(new Date(now.getTime() - 7 * 86_400_000), venue.timezone)}T00:00`, venue.timezone);
  const c = await withTenant(venue.tenantId, async (tx) => {
    const n = async (q: Promise<{ n: number }[]>) => (await q)[0]?.n ?? 0;
    return {
      leave: on(venue, "people") ? await n(tx.select({ n: count() }).from(t.leaveRequest).where(and(eq(t.leaveRequest.venueId, venue.id), eq(t.leaveRequest.status, "pending")))) : 0,
      applicants: on(venue, "people") ? await n(tx.select({ n: count() }).from(t.jobApplication).where(and(eq(t.jobApplication.venueId, venue.id), eq(t.jobApplication.stage, "new")))) : 0,
      claims: on(venue, "rota") ? await n(tx.select({ n: count() }).from(t.shiftOffer).where(and(eq(t.shiftOffer.venueId, venue.id), eq(t.shiftOffer.status, "claimed")))) : 0,
      sheets: on(venue, "rota") ? await n(tx.select({ n: count() }).from(t.staffShift).where(and(eq(t.staffShift.venueId, venue.id), isNotNull(t.staffShift.clockOut), isNull(t.staffShift.approvedAt), gte(t.staffShift.clockIn, weekAgo), lt(t.staffShift.clockIn, now)))) : 0,
      reviews: on(venue, "experience") ? await n(tx.select({ n: count() }).from(t.review).where(and(eq(t.review.venueId, venue.id), isNull(t.review.reply), gte(t.review.postedAt, new Date(now.getTime() - 30 * 86_400_000))))) : 0,
      complaints: on(venue, "experience") ? await n(tx.select({ n: count() }).from(t.complaint).where(and(eq(t.complaint.venueId, venue.id), inArray(t.complaint.status, ["open", "in_progress"])))) : 0,
    };
  });
  const items: TodoItem[] = [];
  if (c.complaints) items.push({ key: "complaints", text: `${plural(c.complaints, "open complaint", "open complaints")}`, count: c.complaints, href: `${o}/complaints`, tone: "warn" });
  if (c.leave) items.push({ key: "leave", text: `${plural(c.leave, "leave request", "leave requests")} to decide`, count: c.leave, href: `${o}/people`, tone: "info" });
  if (c.claims) items.push({ key: "claims", text: `${plural(c.claims, "shift swap or claim", "shift swaps or claims")} to approve`, count: c.claims, href: `${o}/timesheets`, tone: "info" });
  if (c.sheets) items.push({ key: "timesheets", text: `${plural(c.sheets, "timesheet", "timesheets")} to approve before payroll`, count: c.sheets, href: `${o}/timesheets`, tone: "info" });
  if (c.reviews) items.push({ key: "reviews", text: `${plural(c.reviews, "review", "reviews")} to reply to`, count: c.reviews, href: `${o}/reviews`, tone: "info" });
  if (on(venue, "safety")) {
    const reg = await safetyRegisterView(venue, now);
    const over = reg.started ? reg.due.filter((d) => d.overdue).length : 0;
    if (over) items.push({ key: "register", text: `${plural(over, "fire or safety check", "fire or safety checks")} overdue`, count: over, href: `${o}/safety`, tone: "warn" });
  }
  if (on(venue, "rooms") && venue.kind === "hotel") {
    const nr = (await frontDesk(venue, localDate(now, venue.timezone))).arrivals.filter((a) => a.hk !== "inspected").length;
    if (nr) items.push({ key: "arrivals", text: `${plural(nr, "arriving guest's room isn't", "arriving guests' rooms aren't")} ready yet`, count: nr, href: `${o}/frontdesk`, tone: "warn" });
    const insp = (await board(venue, localDate(now, venue.timezone))).filter((r) => r.hkStatus === "clean").length;
    if (insp) items.push({ key: "inspect", text: `${plural(insp, "room is", "rooms are")} waiting for inspection`, count: insp, href: `${o}/rooms`, tone: "info" });
  }
  if (venue.status === "live") {
    const y = yesterdayOf(venue, now), v = await dayCloseView(venue, y);
    if (!v.closed && (v.report.till.sales || v.report.app.orders)) items.push({ key: "close", text: "Yesterday's day close is waiting for sign-off", count: 1, href: `${o}/close?d=${y}`, tone: "warn" });
  }
  if (c.applicants) items.push({ key: "applicants", text: `${plural(c.applicants, "new job applicant", "new job applicants")}`, count: c.applicants, href: `${o}/people`, tone: "info" });
  return items;
}
