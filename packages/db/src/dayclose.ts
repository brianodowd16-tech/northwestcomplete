// End-of-day cash-out and reconciliation for every business unit (venue). Rules live in @round/core (dayclose.ts).
import { assertCanClose, cleanDrawers, closeAlerts, closeChecks, countCash, DayCloseError, drawerLines, expectedCash, localDate, lodgement, lodgementMatch, pickDrawer, zonedToUtc, type CloseFacts } from "@round/core";
import { and, desc, eq, gte, inArray, lt, sql } from "drizzle-orm";
import { withTenant } from "./index";
import * as t from "./schema";
import type { Staff, Venue } from "./services";
import { dayReport, openTabs } from "./till";

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const isManager = (s: Staff) => s.role === "admin";
const clean = (v: unknown, n: number) => String(v ?? "").trim().slice(0, n);
export const yesterdayOf = (venue: Venue, now = new Date()) => localDate(new Date(zonedToUtc(`${localDate(now, venue.timezone)}T12:00`, venue.timezone).getTime() - 86_400_000), venue.timezone);

async function closedRow(venue: Venue, date: string) {
  return withTenant(venue.tenantId, async (tx) => (await tx.select().from(t.dayClose).where(and(eq(t.dayClose.venueId, venue.id), eq(t.dayClose.businessDate, date))))[0] ?? null);
}

/** Counts one drawer by note and coin. Recounting the same drawer replaces the earlier count. */
export async function countDrawer(venue: Venue, staff: Staff, date: string, input: { drawer?: string; floatCents: number; denoms?: Record<string, number | string>; countedCents?: number; paidOutCents?: number; paidOutNote?: string; note?: string }) {
  if (!DATE.test(date)) throw new DayCloseError("Pick the trading day");
  if ((await closedRow(venue, date))?.status === "closed") throw new DayCloseError("That day is closed: a manager can reopen it");
  const drawerName = pickDrawer(input.drawer || (venue.drawers.length === 1 ? venue.drawers[0] : ""), venue.drawers);
  const counted = input.denoms ? countCash(input.denoms) : Math.round(Number(input.countedCents));
  if (!Number.isFinite(counted) || counted < 0) throw new DayCloseError("Enter what's in the drawer");
  const floatCents = Math.max(0, Math.round(input.floatCents || 0)), paidOut = Math.max(0, Math.round(input.paidOutCents || 0));
  if (paidOut && !clean(input.paidOutNote, 120)) throw new DayCloseError("Say what the paid-out was for (e.g. milk from the shop)");
  const r = await dayReport(venue, date);
  // Row-level guide for a single drawer (refunded sales are already out of cashCents); the close works per drawer.
  const expected = floatCents + r.till.cashCents - paidOut;
  const denoms = input.denoms ? Object.fromEntries(Object.entries(input.denoms).map(([k, v]) => [k, Number(v) || 0]).filter(([, v]) => v)) : null;
  return withTenant(venue.tenantId, async (tx) => (await tx.insert(t.cashUp).values({ tenantId: venue.tenantId, venueId: venue.id, businessDate: date, staffId: staff.id, drawer: drawerName, floatCents, expectedCents: expected, countedCents: counted, varianceCents: counted - expected, paidOutCents: paidOut, paidOutNote: clean(input.paidOutNote, 120), denoms, note: clean(input.note, 200) }).returning())[0]);
}

const KINDS = { paid_out: "Paid out", drop: "Safe drop", pay_in: "Pay in" } as const;

/**
 * Cash in or out of a drawer during the day, live from the till: a paid-out (with what for), a safe
 * drop (cash taken to the safe, banked with the lodgement) or a pay-in (change added). Who did it is kept.
 */
export async function recordCashEvent(venue: Venue, staff: Staff, input: { drawer: string; kind: keyof typeof KINDS; cents: number; note?: string }, now = new Date()) {
  if (!(input.kind in KINDS)) throw new DayCloseError("Paid out, safe drop or pay in?");
  const cents = Math.round(Number(input.cents));
  if (!(cents > 0 && cents <= 1_000_000)) throw new DayCloseError("Enter the amount");
  const note = clean(input.note, 120);
  if (input.kind === "paid_out" && !note) throw new DayCloseError("Say what the paid-out was for (keep the receipt in the drawer)");
  const date = localDate(now, venue.timezone), drawer = pickDrawer(input.drawer || (venue.drawers.length === 1 ? venue.drawers[0] : ""), venue.drawers);
  if ((await closedRow(venue, date))?.status === "closed") throw new DayCloseError("Today is closed: a manager can reopen it");
  return withTenant(venue.tenantId, async (tx) => (await tx.insert(t.cashEvent).values({ tenantId: venue.tenantId, venueId: venue.id, businessDate: date, drawer, kind: input.kind, cents, note, staffId: staff.id }).returning())[0]);
}

export async function cashEvents(venue: Venue, date: string) {
  return withTenant(venue.tenantId, (tx) => tx.select({ e: t.cashEvent, by: t.staffUser.name }).from(t.cashEvent).leftJoin(t.staffUser, eq(t.staffUser.id, t.cashEvent.staffId)).where(and(eq(t.cashEvent.venueId, venue.id), eq(t.cashEvent.businessDate, date))).orderBy(desc(t.cashEvent.createdAt)));
}

/** A manager sets the venue's drawers (each till device then picks one). */
export async function setDrawers(venue: Venue, manager: Staff, list: string[]) {
  if (!isManager(manager)) throw new DayCloseError("Only a manager can change the drawers");
  const drawers = cleanDrawers(list);
  await withTenant(venue.tenantId, (tx) => tx.update(t.venue).set({ drawers }).where(eq(t.venue.id, venue.id)));
  return drawers;
}

/** The latest count of each drawer that day. */
export async function drawerCounts(venue: Venue, date: string) {
  const rows = await withTenant(venue.tenantId, (tx) =>
    tx.select({ c: t.cashUp, by: t.staffUser.name }).from(t.cashUp).leftJoin(t.staffUser, eq(t.staffUser.id, t.cashUp.staffId)).where(and(eq(t.cashUp.venueId, venue.id), eq(t.cashUp.businessDate, date))).orderBy(desc(t.cashUp.createdAt)),
  );
  const seen = new Set<string>();
  return rows.filter(({ c }) => (seen.has(c.drawer) ? false : (seen.add(c.drawer), true)));
}

/** Everything for one unit's day: the totals, each check, the drawers, and the sign-off if done. */
export async function dayCloseView(venue: Venue, date: string, input: { terminalCents?: number | null; reasons?: CloseFacts["reasons"] } = {}) {
  const from = zonedToUtc(`${date}T00:00`, venue.timezone), to = new Date(from.getTime() + 86_400_000);
  const [r, drawers, tabs, close, extra, events, cashOrders] = await Promise.all([
    dayReport(venue, date),
    drawerCounts(venue, date),
    openTabs(venue),
    closedRow(venue, date),
    withTenant(venue.tenantId, async (tx) => {
      const room = await tx.select({ n: sql<number>`count(*)::int`, c: sql<number>`coalesce(sum(${t.orders.amountPaidCents}),0)::int` }).from(t.orders).where(and(eq(t.orders.venueId, venue.id), eq(t.orders.provider, "room"), eq(t.orders.status, "paid"), gte(t.orders.paidAt, from), lt(t.orders.paidAt, to)));
      const stuck = await tx.select({ n: sql<number>`count(*)::int` }).from(t.orders).where(and(eq(t.orders.venueId, venue.id), eq(t.orders.status, "pending_payment"), gte(t.orders.createdAt, from), lt(t.orders.createdAt, new Date(Math.min(to.getTime(), Date.now() - 10 * 60_000)))));
      const syncs = await tx.select().from(t.xeroSync).where(and(eq(t.xeroSync.venueId, venue.id), eq(t.xeroSync.businessDate, date), inArray(t.xeroSync.target, ["mypos", "mews"])));
      const pms = await tx.select({ id: t.venueIntegration.id }).from(t.venueIntegration).where(and(eq(t.venueIntegration.venueId, venue.id), eq(t.venueIntegration.kind, "pms")));
      const spa = await tx.select({ n: sql<number>`count(*)::int`, c: sql<number>`coalesce(sum(${t.partnerBooking.totalCents}),0)::int` }).from(t.partnerBooking).where(and(eq(t.partnerBooking.venueId, venue.id), eq(t.partnerBooking.status, "confirmed"), gte(t.partnerBooking.startsAt, from), lt(t.partnerBooking.startsAt, to)));
      return { room: room[0], stuck: stuck[0]?.n ?? 0, mypos: syncs.find((s) => s.target === "mypos"), mews: syncs.find((s) => s.target === "mews"), pms: pms.length > 0, spa: spa[0] };
    }),
    cashEvents(venue, date),
    withTenant(venue.tenantId, (tx) =>
      tx.select({ id: t.orders.id, drawer: t.orders.drawer, refundDrawer: t.orders.refundDrawer, staffId: t.orders.staffId, provider: t.orders.provider, status: t.orders.status, cents: t.orders.amountPaidCents, refunded: t.orders.refundedCents, paidAt: t.orders.paidAt, refundedAt: t.orders.refundedAt })
        .from(t.orders).where(and(eq(t.orders.venueId, venue.id), eq(t.orders.channel, "counter"), inArray(t.orders.provider, ["cash", "mypos_terminal"]), inArray(t.orders.status, ["paid", "refunded"]), gte(t.orders.paidAt, from), lt(t.orders.paidAt, to))),
    ),
  ]);
  const cashSold = cashOrders.filter((o) => o.provider === "cash");
  const lines = drawerLines({
    drawers: venue.drawers,
    // A refunded sale still took the cash first; its refund comes out of the drawer that paid it back.
    sales: cashSold.map((o) => ({ drawer: o.drawer, cents: o.cents })),
    refunds: cashSold.filter((o) => o.status === "refunded").map((o) => ({ drawer: o.refundDrawer ?? o.drawer, cents: o.refunded })),
    events: events.map(({ e }) => ({ drawer: e.drawer, kind: e.kind, cents: e.cents })),
    counts: drawers.map(({ c }) => ({ drawer: c.drawer, floatCents: c.floatCents, countedCents: c.countedCents, paidOutCents: c.paidOutCents })),
  });
  // Each staff member's money: what they took by cash and card, refunded, and moved in and out of drawers.
  const people = new Map<string, { name: string; cashCents: number; cardCents: number; refundCents: number; paidOutCents: number; dropsCents: number }>();
  const person = (id: string | null, name?: string | null) => { const k = id ?? ""; if (!people.has(k)) people.set(k, { name: name ?? r.byStaff.find((x) => x.id === k)?.name ?? "Unknown", cashCents: 0, cardCents: 0, refundCents: 0, paidOutCents: 0, dropsCents: 0 }); return people.get(k)!; };
  for (const o of cashOrders) { const p = person(o.staffId); if (o.provider === "cash") p.cashCents += o.cents; else p.cardCents += o.cents; }
  for (const o of cashOrders.filter((o) => o.status === "refunded")) person(o.staffId).refundCents += o.refunded;
  for (const { e, by } of events) { const p = person(e.staffId, by); if (e.kind === "paid_out") p.paidOutCents += e.cents; if (e.kind === "drop") p.dropsCents += e.cents; }
  const report = extra.mypos?.status === "done" ? "match" : extra.mypos?.status === "error" ? "mismatch" : "not_checked";
  const closed = close?.status === "closed" ? close : null;
  const terminal = report === "match" ? r.till.cardCents : input.terminalCents ?? closed?.terminalCents ?? null;
  const facts: CloseFacts = {
    cash: { floatCents: lines.reduce((s, l) => s + l.floatCents, 0), salesCents: lines.reduce((s, l) => s + l.salesCents, 0), refundsCents: lines.reduce((s, l) => s + l.refundsCents, 0), paidOutCents: lines.reduce((s, l) => s + l.paidOutCents, 0), dropsCents: lines.reduce((s, l) => s + l.dropsCents, 0), payInCents: lines.reduce((s, l) => s + l.payInCents, 0), countedCents: drawers.reduce((s, d) => s + d.c.countedCents, 0), drawers: drawers.length, lines },
    card: { completeCents: r.till.cardCents, terminalCents: terminal, fromReport: report === "match" },
    app: { orders: r.app.orders, paidCents: r.app.paidCents, tipsCents: r.app.tipsCents, providerCheck: report },
    room: { cents: extra.room?.c ?? 0, orders: extra.room?.n ?? 0, pms: extra.mews ? (extra.mews.status === "error" ? "failed" : "posted") : extra.pms ? "manual" : "none" },
    openTabs: date === localDate(new Date(), venue.timezone) || !closed ? tabs.length : 0,
    stuckPayments: extra.stuck,
    reasons: input.reasons ?? { cash: closed?.cashReason, card: closed?.cardReason },
  };
  const checks = closeChecks(facts);
  const banked = closed && closed.lodgementCents > 0
    ? lodgementMatch(date, closed.lodgementCents, await withTenant(venue.tenantId, (tx) => tx.select({ date: t.bankLine.date, amountCents: t.bankLine.amountCents, description: t.bankLine.description }).from(t.bankLine).where(and(eq(t.bankLine.venueId, venue.id), eq(t.bankLine.amountCents, closed.lodgementCents)))))
    : null;
  return { date, report: r, drawers, lines, events, people: [...people.values()].filter((p) => p.cashCents || p.cardCents || p.refundCents || p.paidOutCents || p.dropsCents), facts, checks, expectedCashCents: expectedCash(facts.cash), spa: { bookings: extra.spa?.n ?? 0, cents: extra.spa?.c ?? 0 }, close, closed: !!closed, banked };
}

/** A manager signs the day off: every block cleared, variances explained, the lodgement worked out. */
export async function closeDay(venue: Venue, manager: Staff, date: string, input: { terminalCents?: number | null; nextFloatCents: number; bagRef?: string; cashReason?: string; cardReason?: string; note?: string }) {
  if (!isManager(manager)) throw new DayCloseError("Only a manager can close the day");
  if (!DATE.test(date) || date > localDate(new Date(), venue.timezone)) throw new DayCloseError("Pick a trading day that has started");
  const reasons = { cash: clean(input.cashReason, 300) || null, card: clean(input.cardReason, 300) || null };
  const v = await dayCloseView(venue, date, { terminalCents: input.terminalCents ?? null, reasons });
  if (v.closed) throw new DayCloseError("That day is already closed");
  assertCanClose(v.checks);
  // The bank gets what's in the drawers plus the safe drops, less the float kept for tomorrow.
  const lodge = lodgement(v.facts.cash.countedCents + (v.facts.cash.dropsCents ?? 0), Math.max(0, Math.round(input.nextFloatCents || 0)));
  if (lodge > 0 && !clean(input.bagRef, 40)) throw new DayCloseError("Enter the lodgement bag or slip number");
  const values = {
    tenantId: venue.tenantId, venueId: venue.id, businessDate: date, status: "closed" as const,
    terminalCents: v.facts.card.fromReport ? null : v.facts.card.terminalCents,
    cashVarianceCents: v.facts.cash.countedCents - v.expectedCashCents,
    cardVarianceCents: v.facts.card.terminalCents == null ? 0 : v.facts.card.terminalCents - v.facts.card.completeCents,
    cashReason: reasons.cash, cardReason: reasons.card, nextFloatCents: Math.round(input.nextFloatCents || 0), lodgementCents: lodge, bagRef: clean(input.bagRef, 40), note: clean(input.note, 500),
    snapshot: { facts: v.facts, checks: v.checks, expectedCashCents: v.expectedCashCents, till: v.report.till, app: v.report.app, drawers: v.lines, people: v.people, events: v.events.map(({ e, by }) => ({ drawer: e.drawer, kind: e.kind, cents: e.cents, note: e.note, by })), spa: v.spa },
    closedBy: manager.id, closedAt: new Date(), reopenedBy: null, reopenReason: null,
  };
  return withTenant(venue.tenantId, async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${"close:" + venue.id + ":" + date}))`);
    const [prev] = await tx.select().from(t.dayClose).where(and(eq(t.dayClose.venueId, venue.id), eq(t.dayClose.businessDate, date)));
    if (prev?.status === "closed") throw new DayCloseError("That day is already closed");
    if (prev) return (await tx.update(t.dayClose).set(values).where(eq(t.dayClose.id, prev.id)).returning())[0];
    return (await tx.insert(t.dayClose).values(values).returning())[0];
  });
}

/** Reopens a closed day to fix a count (manager, with a reason that's kept). */
export async function reopenDay(venue: Venue, manager: Staff, date: string, reason: string) {
  if (!isManager(manager)) throw new DayCloseError("Only a manager can reopen a day");
  if (clean(reason, 300).length < 5) throw new DayCloseError("Say why it's being reopened");
  await withTenant(venue.tenantId, async (tx) => {
    const [row] = await tx.select().from(t.dayClose).where(and(eq(t.dayClose.venueId, venue.id), eq(t.dayClose.businessDate, date)));
    if (row?.status !== "closed") throw new DayCloseError("That day isn't closed");
    await tx.update(t.dayClose).set({ status: "reopened", reopenedBy: manager.id, reopenReason: clean(reason, 300) }).where(eq(t.dayClose.id, row.id));
  });
}

/** Recent days for one unit: sales, cash and card variances, lodgement and whether it's signed off. */
export async function closeHistory(venue: Venue, days = 14, now = new Date()) {
  const to = localDate(now, venue.timezone), from = localDate(new Date(now.getTime() - (days - 1) * 86_400_000), venue.timezone);
  const rows = await withTenant(venue.tenantId, (tx) => tx.select().from(t.dayClose).where(and(eq(t.dayClose.venueId, venue.id), gte(t.dayClose.businessDate, from))).orderBy(desc(t.dayClose.businessDate)));
  const out: { date: string; close: (typeof rows)[number] | null }[] = [];
  for (let i = 0; i < days; i++) { const d = localDate(new Date(now.getTime() - i * 86_400_000), venue.timezone); if (d <= to) out.push({ date: d, close: rows.find((r) => r.businessDate === d) ?? null }); }
  return out;
}

/** Every business unit of the client (all venues in the tenant) for one day: sales and close status. */
export async function groupClose(venue: Venue, date: string) {
  return withTenant(venue.tenantId, async (tx) => {
    const units = await tx.select({ id: t.venue.id, name: t.venue.name, slug: t.venue.slug, tz: t.venue.timezone }).from(t.venue).where(eq(t.venue.tenantId, venue.tenantId));
    const closes = await tx.select().from(t.dayClose).where(and(inArray(t.dayClose.venueId, units.map((u) => u.id)), eq(t.dayClose.businessDate, date)));
    return Promise.all(units.map(async (u) => {
      const from = zonedToUtc(`${date}T00:00`, u.tz), to = new Date(from.getTime() + 86_400_000);
      const [s] = await tx.select({ n: sql<number>`count(*)::int`, c: sql<number>`coalesce(sum(${t.orders.amountPaidCents}),0)::int` }).from(t.orders).where(and(eq(t.orders.venueId, u.id), eq(t.orders.status, "paid"), gte(t.orders.paidAt, from), lt(t.orders.paidAt, to)));
      const c = closes.find((x) => x.venueId === u.id && x.status === "closed") ?? null;
      return { ...u, orders: s?.n ?? 0, salesCents: s?.c ?? 0, closed: !!c, cashVarianceCents: c?.cashVarianceCents ?? 0, cardVarianceCents: c?.cardVarianceCents ?? 0, lodgementCents: c?.lodgementCents ?? 0 };
    }));
  });
}

/** For the hourly health job: yesterday not closed by midday. */
export async function closeHealth(venue: Venue, now = new Date()) {
  const y = yesterdayOf(venue, now);
  const from = zonedToUtc(`${y}T00:00`, venue.timezone), to = new Date(from.getTime() + 86_400_000);
  const [sales, close] = await Promise.all([
    withTenant(venue.tenantId, async (tx) => (await tx.select({ n: sql<number>`count(*)::int` }).from(t.orders).where(and(eq(t.orders.venueId, venue.id), eq(t.orders.status, "paid"), gte(t.orders.paidAt, from), lt(t.orders.paidAt, to))))[0]?.n ?? 0),
    closedRow(venue, y),
  ]);
  const hour = Number(new Intl.DateTimeFormat("en-GB", { timeZone: venue.timezone, hour: "2-digit", hour12: false }).format(now)) % 24;
  return closeAlerts(venue.slug, { date: y, hadSales: sales > 0, closed: close?.status === "closed" }, hour);
}
