import { allocate, CHANNELS, checkSplit, DEFAULT_CHANNEL_SPLIT, DEFAULT_GOAL_SPLIT, GOAL_CAPS, GOALS, MarketingError, PARTNER_STAGES, PARTNER_TYPES, partnerCode, rebalance, roas, type AdChannel, type Goal, type PartnerStage, type PartnerType } from "@round/core";
import { and, desc, eq, gte } from "drizzle-orm";
import { systemDb, withTenant } from "./index";
import * as t from "./schema";
import type { Staff, Venue } from "./services";

/** Marketing hub: the plan, weekly spend and ROAS, partners and the change log. Rules live in core/marketing.ts. */
const CH = Object.keys(CHANNELS) as AdChannel[], GO = Object.keys(GOALS) as Goal[];
const log = (venue: Venue, staffId: string | null, text: string) => withTenant(venue.tenantId, (tx) => tx.insert(t.marketingLog).values({ tenantId: venue.tenantId, venueId: venue.id, staffId, text: text.slice(0, 300) }));
const euro = (c: number) => `€${(c / 100).toLocaleString("en-IE", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;

export async function marketingPlan(venue: Venue) {
  const [p] = await withTenant(venue.tenantId, (tx) => tx.select().from(t.marketingPlan).where(eq(t.marketingPlan.venueId, venue.id)));
  return p ?? { venueId: venue.id, tenantId: venue.tenantId, budgetCents: 500000, channels: DEFAULT_CHANNEL_SPLIT, goals: DEFAULT_GOAL_SPLIT, autoRebalance: true, targetYear: 2027, targetMultiple: 5, updatedAt: new Date(0) };
}

/** Managers change the budget, the splits or the automatic rebalance. Every change is logged. */
export async function savePlan(venue: Venue, staff: Staff, input: { budgetCents?: number; channels?: Record<string, unknown>; goals?: Record<string, unknown>; autoRebalance?: boolean }) {
  const cur = await marketingPlan(venue);
  const next = {
    budgetCents: input.budgetCents ?? cur.budgetCents,
    channels: input.channels ? checkSplit(input.channels, CH) : cur.channels,
    goals: input.goals ? checkSplit(input.goals, GO, GOAL_CAPS) : cur.goals,
    autoRebalance: input.autoRebalance ?? cur.autoRebalance,
  };
  if (!Number.isInteger(next.budgetCents) || next.budgetCents < 0 || next.budgetCents > 10_000_000) throw new MarketingError("Enter a monthly budget up to €100,000");
  await withTenant(venue.tenantId, (tx) => tx.insert(t.marketingPlan).values({ venueId: venue.id, tenantId: venue.tenantId, ...next, updatedAt: new Date() }).onConflictDoUpdate({ target: t.marketingPlan.venueId, set: { ...next, updatedAt: new Date() } }));
  const changes = [next.budgetCents !== cur.budgetCents ? `budget ${euro(cur.budgetCents)} → ${euro(next.budgetCents)}` : "", input.channels ? "channel split" : "", input.goals ? "goal split" : "", next.autoRebalance !== cur.autoRebalance ? `weekly rebalance ${next.autoRebalance ? "on" : "off"}` : ""].filter(Boolean);
  if (changes.length) await log(venue, staff.id, `${staff.name} changed ${changes.join(", ")}`);
  return next;
}

/** Spend and revenue for one channel and week (Monday). Re-entering a week replaces it. */
export async function recordSpend(venue: Venue, staff: Staff | null, input: { weekStart: string; channel: string; spendCents: number; revenueCents: number; source?: string }) {
  if (!CH.includes(input.channel as AdChannel)) throw new MarketingError("Pick a channel");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.weekStart) || new Date(`${input.weekStart}T12:00:00Z`).getUTCDay() !== 1) throw new MarketingError("Weeks start on a Monday");
  for (const v of [input.spendCents, input.revenueCents]) if (!Number.isInteger(v) || v < 0) throw new MarketingError("Amounts can't be negative");
  const row = { spendCents: input.spendCents, revenueCents: input.revenueCents, source: input.source ?? "entered" };
  await withTenant(venue.tenantId, (tx) => tx.insert(t.marketingSpend).values({ tenantId: venue.tenantId, venueId: venue.id, weekStart: input.weekStart, channel: input.channel, ...row }).onConflictDoUpdate({ target: [t.marketingSpend.venueId, t.marketingSpend.weekStart, t.marketingSpend.channel], set: row }));
  if (staff) await log(venue, staff.id, `${staff.name} entered ${CHANNELS[input.channel as AdChannel].split(" (")[0]} for the week of ${input.weekStart}: ${euro(input.spendCents)} spent, ${euro(input.revenueCents)} booked`);
}

/** ROAS by channel for the latest week with data and for the last four weeks. */
export async function marketingResults(venue: Venue) {
  const since = new Date(Date.now() - 35 * 86_400_000).toISOString().slice(0, 10);
  const rows = await withTenant(venue.tenantId, (tx) => tx.select().from(t.marketingSpend).where(and(eq(t.marketingSpend.venueId, venue.id), gte(t.marketingSpend.weekStart, since))));
  const lastWeek = rows.reduce((m, r) => (r.weekStart > m ? r.weekStart : m), "");
  const sum = (rs: typeof rows) => ({ spend: rs.reduce((a, r) => a + r.spendCents, 0), revenue: rs.reduce((a, r) => a + r.revenueCents, 0) });
  const byChannel = Object.fromEntries(CH.map((c) => {
    const w = sum(rows.filter((r) => r.channel === c && r.weekStart === lastWeek)), m = sum(rows.filter((r) => r.channel === c));
    return [c, { week: { ...w, roas: roas(w.spend, w.revenue) }, month: { ...m, roas: roas(m.spend, m.revenue) } }];
  })) as Record<AdChannel, { week: { spend: number; revenue: number; roas: number | null }; month: { spend: number; revenue: number; roas: number | null } }>;
  const all = sum(rows), wk = sum(rows.filter((r) => r.weekStart === lastWeek));
  return { lastWeek: lastWeek || null, byChannel, week: { ...wk, roas: roas(wk.spend, wk.revenue) }, month: { ...all, roas: roas(all.spend, all.revenue) } };
}

/** The weekly job (and the manager's "run now"): move up to 10 points of the channel split towards the best ROAS. */
export async function weeklyRebalance(venue: Venue, staff: Staff | null) {
  const plan = await marketingPlan(venue);
  if (!plan.autoRebalance && !staff) return { moved: 0, reason: "Weekly rebalance is off" };
  const res = await marketingResults(venue);
  const r = rebalance(plan.channels as Record<AdChannel, number>, Object.fromEntries(CH.map((c) => [c, res.byChannel[c].week.roas])));
  if (r.moved) await withTenant(venue.tenantId, (tx) => tx.insert(t.marketingPlan).values({ venueId: venue.id, tenantId: venue.tenantId, budgetCents: plan.budgetCents, channels: r.split, goals: plan.goals, autoRebalance: plan.autoRebalance, updatedAt: new Date() }).onConflictDoUpdate({ target: t.marketingPlan.venueId, set: { channels: r.split, updatedAt: new Date() } }));
  await log(venue, staff?.id ?? null, r.moved ? `Rebalance: moved ${r.moved} points from ${r.from} to ${r.to} (${r.reason})` : `Rebalance: nothing moved (${r.reason})`);
  return { moved: r.moved, reason: r.reason };
}

export async function addPartner(venue: Venue, staff: Staff, input: { name: string; type: string }) {
  const name = String(input.name ?? "").trim().slice(0, 80);
  if (!name) throw new MarketingError("Name the partner");
  if (!(input.type in PARTNER_TYPES)) throw new MarketingError("Pick a partner type");
  return withTenant(venue.tenantId, async (tx) => {
    const taken = (await tx.select({ code: t.marketingPartner.code }).from(t.marketingPartner).where(eq(t.marketingPartner.venueId, venue.id))).map((r) => r.code);
    const [p] = await tx.insert(t.marketingPartner).values({ tenantId: venue.tenantId, venueId: venue.id, name, type: input.type as PartnerType, code: partnerCode(name, taken) }).returning();
    await tx.insert(t.marketingLog).values({ tenantId: venue.tenantId, venueId: venue.id, staffId: staff.id, text: `${staff.name} added partner ${name} (${PARTNER_TYPES[input.type as PartnerType]}), code ${p.code}` });
    return p;
  });
}

export async function setPartnerStage(venue: Venue, staff: Staff, id: string, stage: string) {
  if (!PARTNER_STAGES.includes(stage as PartnerStage)) throw new MarketingError("Pick a stage");
  const [p] = await withTenant(venue.tenantId, (tx) => tx.update(t.marketingPartner).set({ stage }).where(and(eq(t.marketingPartner.id, id), eq(t.marketingPartner.venueId, venue.id))).returning());
  if (!p) throw new MarketingError("Partner not found");
  await log(venue, staff.id, `${staff.name} moved ${p.name} to ${stage}`);
}

export async function marketingHub(venue: Venue) {
  const [plan, results, partners, entries] = await Promise.all([
    marketingPlan(venue),
    marketingResults(venue),
    withTenant(venue.tenantId, (tx) => tx.select().from(t.marketingPartner).where(eq(t.marketingPartner.venueId, venue.id)).orderBy(t.marketingPartner.name)),
    withTenant(venue.tenantId, (tx) => tx.select().from(t.marketingLog).where(eq(t.marketingLog.venueId, venue.id)).orderBy(desc(t.marketingLog.createdAt)).limit(12)),
  ]);
  return { plan, results, partners, log: entries, byChannel: allocate(plan.budgetCents, plan.channels as Record<AdChannel, number>), byGoal: allocate(plan.budgetCents, plan.goals as Record<Goal, number>) };
}

export async function venuesWithMarketing() {
  return systemDb().select({ venueId: t.marketingPlan.venueId }).from(t.marketingPlan).where(eq(t.marketingPlan.autoRebalance, true));
}
