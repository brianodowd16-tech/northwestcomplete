// Workforce: breaks, timesheets against the rota, approval, open shifts and swaps, labour against sales.
// Rules live in @round/core (workforce.ts).
import { attendance, breakOk, canTake, checkAdjust, labourPct, localDate, paidMinutes, WorkforceError, zonedToUtc, type AttendanceRow } from "@round/core";
import { and, asc, eq, gte, inArray, isNotNull, isNull, lt, or, sql } from "drizzle-orm";
import { withTenant } from "./index";
import * as t from "./schema";
import type { Staff, Venue } from "./services";

type Role = "bar" | "floor" | "kitchen" | "manager" | "other";
const ROLES: Role[] = ["bar", "floor", "kitchen", "manager", "other"];

/** A local date and HH:MM pair as UTC; an end at or before the start runs past midnight. */
function span(venue: Venue, date: string, start: string, end: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(start) || !/^\d{2}:\d{2}$/.test(end)) throw new WorkforceError("Choose the date and times");
  const s = zonedToUtc(`${date}T${start}`, venue.timezone);
  let e = zonedToUtc(`${date}T${end}`, venue.timezone);
  if (e <= s) e = new Date(e.getTime() + 86_400_000);
  return { startsAt: s, endsAt: e };
}

// ---------------------------------------------------------------- breaks

/** Starts or ends a break on the staff member's open clock-in. */
export async function toggleBreak(staff: Staff) {
  return withTenant(staff.tenantId, async (tx) => {
    const [open] = await tx.select().from(t.staffShift).where(and(eq(t.staffShift.staffId, staff.id), isNull(t.staffShift.clockOut)));
    if (!open) throw new WorkforceError("Clock in first");
    if (!open.breakStartedAt) return (await tx.update(t.staffShift).set({ breakStartedAt: new Date() }).where(eq(t.staffShift.id, open.id)).returning())[0];
    const m = Math.max(1, Math.round((Date.now() - open.breakStartedAt.getTime()) / 60_000));
    return (await tx.update(t.staffShift).set({ breakStartedAt: null, breakMinutes: open.breakMinutes + m }).where(eq(t.staffShift.id, open.id)).returning())[0];
  });
}

// ---------------------------------------------------------------- timesheets

/**
 * A day range's timesheets: every published rota shift and every clock-in, matched (late, no-show, left
 * early, unrostered), with breaks checked against the law, paid hours, cost and approval.
 */
export async function timesheets(venue: Venue, from: string, to: string, now = new Date()) {
  const start = zonedToUtc(`${from}T00:00`, venue.timezone), end = zonedToUtc(`${to}T23:59`, venue.timezone);
  const data = await withTenant(venue.tenantId, async (tx) => ({
    rota: await tx.select().from(t.rotaShift).where(and(eq(t.rotaShift.venueId, venue.id), eq(t.rotaShift.published, true), gte(t.rotaShift.startsAt, start), lt(t.rotaShift.startsAt, end))),
    worked: await tx.select().from(t.staffShift).where(and(eq(t.staffShift.venueId, venue.id), gte(t.staffShift.clockIn, new Date(start.getTime() - 3_600_000)), lt(t.staffShift.clockIn, end))),
    team: await tx.select({ id: t.staffUser.id, name: t.staffUser.name, rate: t.staffUser.hourlyRateCents }).from(t.staffUser).where(eq(t.staffUser.venueId, venue.id)).orderBy(asc(t.staffUser.name)),
  }));
  const rows = attendance(data.rota, data.worked, now).map((a: AttendanceRow) => {
    const r = data.rota.find((x) => x.id === a.rotaId) ?? null, w = data.worked.find((x) => x.id === a.workedId) ?? null;
    const paid = w ? paidMinutes(w.clockIn, w.clockOut, w.breakMinutes, now) : 0;
    return {
      ...a,
      name: data.team.find((s) => s.id === a.staffId)?.name ?? "",
      rota: r,
      worked: w,
      paidMinutes: paid,
      costCents: w ? Math.round((paid / 60) * w.hourlyRateCents) : 0,
      breaks: w ? breakOk(w.clockIn, w.clockOut, w.breakMinutes, now) : null,
      at: (w?.clockIn ?? r!.startsAt).getTime(),
    };
  });
  rows.sort((a, b) => a.at - b.at);
  const closed = rows.filter((r) => r.worked?.clockOut);
  return {
    rows,
    team: data.team,
    toApprove: closed.filter((r) => !r.worked!.approvedAt).length,
    issues: rows.filter((r) => r.status.some((s) => s === "late" || s === "no_show" || s === "left_early" || s === "unrostered") || (r.breaks && !r.breaks.ok && r.worked?.clockOut)).length,
    paidHours: Math.round(rows.reduce((s, r) => s + r.paidMinutes, 0) / 6) / 10,
    costCents: rows.reduce((s, r) => s + r.costCents, 0),
  };
}

/** A manager corrects a clock-in (forgot to clock out, break not recorded). The reason is kept. */
export async function adjustShift(venue: Venue, manager: Staff, id: string, input: { date: string; start: string; end: string; breakMinutes: number; reason: string }) {
  const { startsAt, endsAt } = span(venue, input.date, input.start, input.end);
  checkAdjust(startsAt, endsAt, input.breakMinutes, input.reason);
  const [row] = await withTenant(venue.tenantId, (tx) =>
    tx.update(t.staffShift).set({ clockIn: startsAt, clockOut: endsAt, breakMinutes: input.breakMinutes, breakStartedAt: null, adjustNote: `${manager.name}: ${input.reason.trim().slice(0, 200)}`, approvedAt: new Date(), approvedBy: manager.id }).where(and(eq(t.staffShift.id, id), eq(t.staffShift.venueId, venue.id))).returning(),
  );
  if (!row) throw new WorkforceError("Not found");
  return row;
}

/** Records hours worked without a clock-in (e.g. the kiosk was down), with a reason. */
export async function addWorked(venue: Venue, manager: Staff, input: { staffId: string; date: string; start: string; end: string; breakMinutes: number; reason: string }) {
  const { startsAt, endsAt } = span(venue, input.date, input.start, input.end);
  checkAdjust(startsAt, endsAt, input.breakMinutes, input.reason);
  return withTenant(venue.tenantId, async (tx) => {
    const [s] = await tx.select().from(t.staffUser).where(and(eq(t.staffUser.id, input.staffId), eq(t.staffUser.venueId, venue.id)));
    if (!s) throw new WorkforceError("Choose someone on the team");
    return (await tx.insert(t.staffShift).values({ tenantId: venue.tenantId, venueId: venue.id, staffId: s.id, clockIn: startsAt, clockOut: endsAt, breakMinutes: input.breakMinutes, hourlyRateCents: s.hourlyRateCents, adjustNote: `${manager.name}: ${input.reason.trim().slice(0, 200)}`, approvedAt: new Date(), approvedBy: manager.id }).returning())[0];
  });
}

/** Approves every finished clock-in in the range (or the given ones). */
export async function approveTimesheets(venue: Venue, manager: Staff, from: string, to: string, ids?: string[]) {
  const start = zonedToUtc(`${from}T00:00`, venue.timezone), end = zonedToUtc(`${to}T23:59`, venue.timezone);
  const rows = await withTenant(venue.tenantId, (tx) =>
    tx.update(t.staffShift).set({ approvedAt: new Date(), approvedBy: manager.id }).where(and(eq(t.staffShift.venueId, venue.id), isNotNull(t.staffShift.clockOut), isNull(t.staffShift.approvedAt), gte(t.staffShift.clockIn, start), lt(t.staffShift.clockIn, end), ids?.length ? inArray(t.staffShift.id, ids) : undefined)).returning({ id: t.staffShift.id }),
  );
  return rows.length;
}

// ---------------------------------------------------------------- open shifts and swaps

export async function postOpenShift(venue: Venue, input: { date: string; start: string; end: string; role: string; note?: string }) {
  const { startsAt, endsAt } = span(venue, input.date, input.start, input.end);
  if (!ROLES.includes(input.role as Role)) throw new WorkforceError("Choose a role");
  return withTenant(venue.tenantId, async (tx) => (await tx.insert(t.shiftOffer).values({ tenantId: venue.tenantId, venueId: venue.id, kind: "open", startsAt, endsAt, role: input.role as Role, note: String(input.note ?? "").slice(0, 200) }).returning())[0]);
}

/** Offers one of your published rota shifts to the team. */
export async function offerSwap(venue: Venue, staff: Staff, rotaShiftId: string, note = "") {
  return withTenant(venue.tenantId, async (tx) => {
    const [r] = await tx.select().from(t.rotaShift).where(and(eq(t.rotaShift.id, rotaShiftId), eq(t.rotaShift.staffId, staff.id), eq(t.rotaShift.published, true)));
    if (!r) throw new WorkforceError("That isn't one of your shifts");
    if (r.startsAt < new Date()) throw new WorkforceError("That shift has started");
    const [dup] = await tx.select().from(t.shiftOffer).where(and(eq(t.shiftOffer.rotaShiftId, r.id), inArray(t.shiftOffer.status, ["open", "claimed"])));
    if (dup) throw new WorkforceError("Already offered");
    return (await tx.insert(t.shiftOffer).values({ tenantId: venue.tenantId, venueId: venue.id, kind: "swap", rotaShiftId: r.id, fromStaffId: staff.id, startsAt: r.startsAt, endsAt: r.endsAt, role: r.role, note: note.slice(0, 200) }).returning())[0];
  });
}

/** Takes an open shift or a colleague's offered one, if you're free; a manager then approves. */
export async function claimOffer(venue: Venue, staff: Staff, id: string) {
  return withTenant(venue.tenantId, async (tx) => {
    const [o] = await tx.select().from(t.shiftOffer).where(and(eq(t.shiftOffer.id, id), eq(t.shiftOffer.venueId, venue.id), eq(t.shiftOffer.status, "open")));
    if (!o) throw new WorkforceError("Someone got there first");
    if (o.fromStaffId === staff.id) throw new WorkforceError("That's your own shift");
    const date = localDate(o.startsAt, venue.timezone);
    const mine = await tx.select({ startsAt: t.rotaShift.startsAt, endsAt: t.rotaShift.endsAt }).from(t.rotaShift).where(and(eq(t.rotaShift.staffId, staff.id), lt(t.rotaShift.startsAt, o.endsAt), gte(t.rotaShift.endsAt, o.startsAt)));
    const off = await tx.select({ date: t.staffUnavailable.date }).from(t.staffUnavailable).where(and(eq(t.staffUnavailable.staffId, staff.id), eq(t.staffUnavailable.date, date)));
    const ok = canTake({ startsAt: o.startsAt, endsAt: o.endsAt, date }, mine, off.map((x) => String(x.date)));
    if (!ok.ok) throw new WorkforceError(ok.reason);
    const [row] = await tx.update(t.shiftOffer).set({ status: "claimed", claimedBy: staff.id }).where(and(eq(t.shiftOffer.id, o.id), eq(t.shiftOffer.status, "open"))).returning();
    if (!row) throw new WorkforceError("Someone got there first");
    return row;
  });
}

/** Approving writes the rota: an open shift becomes the claimer's published shift; a swap moves to them. */
export async function decideOffer(venue: Venue, manager: Staff, id: string, approve: boolean) {
  return withTenant(venue.tenantId, async (tx) => {
    const [o] = await tx.update(t.shiftOffer).set({ status: approve ? "approved" : "open", claimedBy: approve ? undefined : null, decidedBy: manager.id }).where(and(eq(t.shiftOffer.id, id), eq(t.shiftOffer.venueId, venue.id), eq(t.shiftOffer.status, "claimed"))).returning();
    if (!o) throw new WorkforceError("Nothing to decide");
    if (approve) {
      if (o.kind === "open") await tx.insert(t.rotaShift).values({ tenantId: venue.tenantId, venueId: venue.id, staffId: o.claimedBy!, startsAt: o.startsAt, endsAt: o.endsAt, role: o.role, note: o.note, published: true });
      else await tx.update(t.rotaShift).set({ staffId: o.claimedBy! }).where(eq(t.rotaShift.id, o.rotaShiftId!));
    }
    return o;
  });
}

export async function cancelOffer(venue: Venue, staff: Staff, id: string) {
  const [o] = await withTenant(venue.tenantId, (tx) =>
    tx.update(t.shiftOffer).set({ status: "cancelled" }).where(and(eq(t.shiftOffer.id, id), eq(t.shiftOffer.venueId, venue.id), inArray(t.shiftOffer.status, ["open", "claimed"]), staff.role === "admin" ? undefined : eq(t.shiftOffer.fromStaffId, staff.id))).returning(),
  );
  if (!o) throw new WorkforceError("Nothing to cancel");
}

/** Offers still in play (future), with names. */
export async function offers(venue: Venue) {
  return withTenant(venue.tenantId, async (tx) => {
    const rows = await tx.select().from(t.shiftOffer).where(and(eq(t.shiftOffer.venueId, venue.id), inArray(t.shiftOffer.status, ["open", "claimed"]), gte(t.shiftOffer.endsAt, new Date()))).orderBy(asc(t.shiftOffer.startsAt));
    const ids = [...new Set(rows.flatMap((r) => [r.fromStaffId, r.claimedBy]).filter((x): x is string => !!x))];
    const names = ids.length ? await tx.select({ id: t.staffUser.id, name: t.staffUser.name }).from(t.staffUser).where(inArray(t.staffUser.id, ids)) : [];
    const n = (id: string | null) => names.find((x) => x.id === id)?.name ?? null;
    return rows.map((r) => ({ ...r, from: n(r.fromStaffId), claimer: n(r.claimedBy) }));
  });
}

// ---------------------------------------------------------------- labour against sales

/** Today so far: labour cost of everyone clocked in (to now) against net sales (ex VAT and tips). */
export async function labourToday(venue: Venue, now = new Date()) {
  const day = localDate(now, venue.timezone), start = zonedToUtc(`${day}T00:00`, venue.timezone);
  return withTenant(venue.tenantId, async (tx) => {
    const worked = await tx.select().from(t.staffShift).where(and(eq(t.staffShift.venueId, venue.id), or(gte(t.staffShift.clockIn, start), isNull(t.staffShift.clockOut))));
    const cost = worked.reduce((s, w) => s + Math.round((paidMinutes(w.clockIn, w.clockOut, w.breakMinutes, now) / 60) * w.hourlyRateCents), 0);
    const [sales] = await tx
      .select({ net: sql<number>`coalesce(sum(${t.orders.grossCents} - ${t.orders.vat9Cents} - ${t.orders.vat23Cents}), 0)::int` })
      .from(t.orders)
      .where(and(eq(t.orders.venueId, venue.id), eq(t.orders.status, "paid"), isNull(t.orders.invoiceId), gte(t.orders.paidAt, start)));
    const onNow = worked.filter((w) => !w.clockOut).length;
    return { costCents: cost, netSalesCents: sales.net, pct: labourPct(cost, sales.net), targetPct: venue.labourTargetPct, onNow };
  });
}

export async function setLabourTarget(venue: Venue, pct: number) {
  if (!Number.isInteger(pct) || pct < 5 || pct > 80) throw new WorkforceError("Target between 5% and 80%");
  await withTenant(venue.tenantId, (tx) => tx.update(t.venue).set({ labourTargetPct: pct }).where(eq(t.venue.id, venue.id)));
}

