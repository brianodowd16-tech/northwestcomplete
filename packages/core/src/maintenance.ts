/**
 * Maintenance (the Snapfix features a venue needs): photo tasks by location and priority, planned
 * maintenance on a schedule, contractor links, and the numbers that show what keeps breaking.
 */
import type { AlertSpec } from "./platform";
import { addMonths } from "./safety";

export class FixError extends Error {}

export const PRIORITIES = {
  urgent: { name: "Urgent", hint: "Safety risk or stopping service: fix today" },
  normal: { name: "Normal", hint: "This week" },
  low: { name: "Low", hint: "When there's time" },
} as const;
export type Priority = keyof typeof PRIORITIES;
export const FIX_STATUS = { open: "To do", doing: "In progress", done: "Done" } as const;
export type FixStatus = keyof typeof FIX_STATUS;

export const EVERY = { week: "Weekly", month: "Monthly", quarter: "Every 3 months", half: "Every 6 months", year: "Yearly" } as const;
export type Every = keyof typeof EVERY;

/** Planned jobs to start a pub, restaurant or hotel with (the venue edits them). */
export const STARTER_PLANS: { title: string; every: Every; proof: boolean }[] = [
  { title: "Clean beer lines", every: "week", proof: false },
  { title: "Descale coffee machine and glass washer", every: "month", proof: false },
  { title: "Deep clean extractor canopy and filters", every: "quarter", proof: true },
  { title: "Test emergency lighting and fire alarm", every: "month", proof: true },
  { title: "Fire extinguishers serviced", every: "year", proof: true },
  { title: "Gas safety inspection", every: "year", proof: true },
  { title: "Electrical periodic inspection", every: "year", proof: true },
  { title: "Pest control visit", every: "quarter", proof: true },
  { title: "Flush little-used taps and showers (legionella)", every: "week", proof: false },
];

const DAY = 86_400_000;
const addDays = (date: string, n: number) => new Date(Date.parse(date + "T12:00:00Z") + n * DAY).toISOString().slice(0, 10);

/** The next date after `date` on a schedule. */
export function nextAfter(date: string, every: Every) {
  return every === "week" ? addDays(date, 7) : addMonths(date, { month: 1, quarter: 3, half: 6, year: 12 }[every]);
}

/**
 * The next due date of a planned job: the start date, or one interval after the last due date that was
 * done. Planned tasks are created this many days ahead so they show in the list before they're due.
 */
export const PLAN_LEAD_DAYS = 7;
export function nextDue(startOn: string, every: Every, lastDueOn: string | null) {
  return lastDueOn ? nextAfter(lastDueOn, every) : startOn;
}
export const shouldCreate = (due: string, today: string) => due <= addDays(today, PLAN_LEAD_DAYS);

/** Short code for a location's QR link. */
export function locationCode(rand: () => number = Math.random) {
  const a = "abcdefghjkmnpqrstuvwxyz23456789";
  return Array.from({ length: 6 }, () => a[Math.floor(rand() * a.length)]).join("");
}

/** Accepts a photo the browser has already shrunk: JPEG/PNG/WebP data URL, at most ~600 KB. */
export function parsePhoto(dataUrl: string | null | undefined) {
  if (!dataUrl) return null;
  const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  if (!m) throw new FixError("Send a JPEG, PNG or WebP photo");
  const data = Buffer.from(m[2], "base64");
  if (data.length > 600_000) throw new FixError("That photo is too big");
  return { mime: m[1], data };
}

export interface TaskFacts { id: string; locationId: string | null; location: string; priority: Priority; status: FixStatus; createdAt: Date; doneAt: Date | null; dueOn: string | null; planId: string | null }

/** Track: open by priority, overdue, average time to fix, and locations with repeat faults (3+ in 90 days). */
export function fixStats(tasks: TaskFacts[], today: string, now = new Date()) {
  const open = tasks.filter((t) => t.status !== "done");
  const done = tasks.filter((t) => t.status === "done" && t.doneAt && !t.planId && now.getTime() - t.doneAt.getTime() < 90 * DAY);
  const hours = done.map((t) => (t.doneAt!.getTime() - t.createdAt.getTime()) / 3_600_000);
  const recent = tasks.filter((t) => !t.planId && t.locationId && now.getTime() - t.createdAt.getTime() < 90 * DAY);
  const byLoc = new Map<string, number>();
  for (const t of recent) byLoc.set(t.location, (byLoc.get(t.location) ?? 0) + 1);
  return {
    open: open.length,
    urgent: open.filter((t) => t.priority === "urgent").length,
    overdue: open.filter((t) => t.dueOn && t.dueOn < today).length,
    avgHoursToFix: hours.length ? Math.round((hours.reduce((a, b) => a + b, 0) / hours.length) * 10) / 10 : null,
    repeat: [...byLoc].filter(([, n]) => n >= 3).sort((a, b) => b[1] - a[1]).map(([location, count]) => ({ location, count })),
  };
}

/** Alerts for managers: urgent jobs open over 24 hours, and planned jobs past due. */
export function fixAlerts(slug: string, tasks: TaskFacts[], today: string, now = new Date()): AlertSpec[] {
  const a: AlertSpec[] = [];
  const stale = tasks.filter((t) => t.status !== "done" && t.priority === "urgent" && now.getTime() - t.createdAt.getTime() > DAY);
  if (stale.length) a.push({ key: "fix:urgent", severity: "error", title: `${stale.length} urgent repair${stale.length > 1 ? "s" : ""} open over 24 hours`, detail: [...new Set(stale.map((t) => t.location))].join(", "), href: `/office/${slug}/maintenance` });
  const late = tasks.filter((t) => t.status !== "done" && t.planId && t.dueOn && t.dueOn < today);
  if (late.length) a.push({ key: "fix:overdue", severity: "warn", title: `${late.length} planned maintenance job${late.length > 1 ? "s" : ""} overdue`, detail: "Check the Plan list.", href: `/office/${slug}/maintenance` });
  return a;
}
