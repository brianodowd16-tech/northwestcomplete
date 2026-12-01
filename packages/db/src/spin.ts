// The daily spin: once per member per venue-local day, prize chosen here with a secure random number,
// credited as loyalty points in the same transaction. Rules live in @round/core (spin.ts).
import { randomInt } from "node:crypto";
import { drawSpin, featureOn, localDate, SpinError } from "@round/core";
import { and, desc, eq } from "drizzle-orm";
import { withTenant } from "./index";
import * as t from "./schema";
import type { Venue } from "./services";

async function membership(tx: Parameters<Parameters<typeof withTenant>[1]>[0], venue: Venue, customerId: string) {
  const [m] = await tx.select().from(t.membership).where(and(eq(t.membership.programmeId, venue.programmeId), eq(t.membership.customerId, customerId)));
  return m ?? null;
}

/** Whether this guest can spin today, and their last result. */
export async function spinStatus(venue: Venue, customerId: string, now = new Date()) {
  if (!featureOn(venue.features, "spin")) return { enabled: false as const };
  const today = localDate(now, venue.timezone);
  return withTenant(venue.tenantId, async (tx) => {
    const m = await membership(tx, venue, customerId);
    if (!m) return { enabled: true as const, member: false, available: false, last: null };
    const [last] = await tx.select().from(t.dailySpin).where(eq(t.dailySpin.membershipId, m.id)).orderBy(desc(t.dailySpin.date)).limit(1);
    return { enabled: true as const, member: true, available: last?.date !== today, last: last ? { date: last.date, points: last.points } : null };
  });
}

/** Spins once for today. A second spin the same day (another tab, a double tap) is refused. */
export async function spin(venue: Venue, customerId: string, now = new Date(), rand: () => number = () => randomInt(0, 1_000_000) / 1_000_000) {
  if (!featureOn(venue.features, "spin")) throw new SpinError("The daily spin isn't on here");
  const today = localDate(now, venue.timezone);
  const result = drawSpin(rand());
  return withTenant(venue.tenantId, async (tx) => {
    const m = await membership(tx, venue, customerId);
    if (!m) throw new SpinError("Join to spin");
    const [row] = await tx.insert(t.dailySpin).values({ membershipId: m.id, date: today, tenantId: venue.tenantId, venueId: venue.id, points: result.points }).onConflictDoNothing().returning();
    if (!row) throw new SpinError("You've had today's spin: come back tomorrow");
    await tx.insert(t.loyaltyLedger).values({ tenantId: venue.tenantId, membershipId: m.id, kind: "points", delta: result.points, reason: "daily_spin" });
    return result;
  });
}
