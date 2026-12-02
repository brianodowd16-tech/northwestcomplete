// A client with several venues (a "group"): one view of every venue, and managers switch between the
// venues where they have their own account (same email, manager role). Each venue's data stays its own.
import { localDate, zonedToUtc } from "@round/core";
import { and, eq, gte, lt, sql } from "drizzle-orm";
import { systemDb, withTenant } from "./index";
import * as t from "./schema";
import type { Staff, Venue } from "./services";

/** The venues this manager can open: their own, plus any venue of the same client where their email is a manager. */
export async function myVenues(staff: Staff) {
  const rows = await systemDb()
    .select({ staffId: t.staffUser.id, venueId: t.venue.id, name: t.venue.name, slug: t.venue.slug, tenantId: t.venue.tenantId, tz: t.venue.timezone, status: t.venue.status })
    .from(t.staffUser).innerJoin(t.venue, eq(t.venue.id, t.staffUser.venueId))
    .where(and(eq(sql`lower(${t.staffUser.email})`, staff.email.toLowerCase()), eq(t.staffUser.role, "admin")));
  const mine = rows.find((r) => r.staffId === staff.id);
  return mine ? rows.filter((r) => r.tenantId === mine.tenantId) : [];
}

/** The account to switch to for another venue, or null if this manager has none there. */
export async function switchTarget(staff: Staff, venueSlug: string) {
  if (staff.role !== "admin") return null;
  return (await myVenues(staff)).find((v) => v.slug === venueSlug)?.staffId ?? null;
}

/** Today and the last 7 days for every venue the manager can open, plus yesterday's close and open alerts. */
export async function groupOverview(staff: Staff, now = new Date()) {
  const venues = await myVenues(staff);
  return Promise.all(venues.map(async (v) => {
    const today = localDate(now, v.tz), start = zonedToUtc(`${today}T00:00`, v.tz), week = new Date(start.getTime() - 6 * 86_400_000);
    const yesterday = localDate(new Date(start.getTime() - 12 * 3_600_000), v.tz);
    return withTenant(v.tenantId, async (tx) => {
      const sum = async (from: Date, to: Date) => (await tx.select({ n: sql<number>`count(*)::int`, c: sql<number>`coalesce(sum(${t.orders.grossCents}),0)::int` }).from(t.orders).where(and(eq(t.orders.venueId, v.venueId), eq(t.orders.status, "paid"), gte(t.orders.paidAt, from), lt(t.orders.paidAt, to))))[0];
      const [d, w] = await Promise.all([sum(start, now), sum(week, now)]);
      const [close] = await tx.select({ status: t.dayClose.status, cash: t.dayClose.cashVarianceCents, card: t.dayClose.cardVarianceCents }).from(t.dayClose).where(and(eq(t.dayClose.venueId, v.venueId), eq(t.dayClose.businessDate, yesterday)));
      const alerts = (await tx.select({ n: sql<number>`count(*)::int` }).from(t.venueAlert).where(and(eq(t.venueAlert.venueId, v.venueId), sql`${t.venueAlert.resolvedAt} is null`)))[0]?.n ?? 0;
      return { ...v, today: { orders: d.n, cents: d.c }, week: { orders: w.n, cents: w.c }, yesterdayClosed: close?.status === "closed", varianceCents: close?.status === "closed" ? close.cash + close.card : 0, alerts, current: v.staffId === staff.id };
    });
  }));
}
