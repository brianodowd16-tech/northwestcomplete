/**
 * Marketing hub rules: the budget split by channel and by goal, ROAS, the weekly rebalance (moves at most
 * MAX_WEEKLY_SHIFT points of the channel split, and only towards a better return), partner codes and commission.
 * Complete never spends money itself: the hub plans, records and suggests; ad accounts stay the venue's own.
 */
export class MarketingError extends Error {}

export const CHANNELS = {
  google: "Google (Search, Performance Max, Hotel Ads, Business Profile)",
  meta: "Meta (Instagram and Facebook)",
  partners: "Partners (golf clubs, agencies, planners)",
  tiktok: "TikTok",
  pinterest: "Pinterest",
  email: "Email and retargeting",
  testing: "Testing (new placements)",
} as const;
export type AdChannel = keyof typeof CHANNELS;
export const GOALS = { midweek: "Midweek breaks", spa: "Spa", weddings: "Weddings", cafe: "Café", events: "Events", testing: "Testing" } as const;
export type Goal = keyof typeof GOALS;

export const DEFAULT_CHANNEL_SPLIT: Record<AdChannel, number> = { google: 32, meta: 27, partners: 14, tiktok: 10, pinterest: 7, email: 5, testing: 5 };
export const DEFAULT_GOAL_SPLIT: Record<Goal, number> = { midweek: 32, spa: 23, weddings: 17, cafe: 13, events: 10, testing: 5 };
/** The venue's own caps on a goal's share of the budget (Drumhierny: weddings never above 20%). */
export const GOAL_CAPS: Partial<Record<Goal, number>> = { weddings: 20 };
export const MAX_WEEKLY_SHIFT = 10;

export const PARTNER_TYPES = { golf: "Golf clubs", agency: "Founder and retreat agencies", planner: "International event and wedding planners", other: "Other" } as const;
export type PartnerType = keyof typeof PARTNER_TYPES;
export const PARTNER_STAGES = ["contacted", "visited", "contracted", "producing", "paused"] as const;
export type PartnerStage = (typeof PARTNER_STAGES)[number];
/** Commission in basis points: buyouts and wedding blocks pay more, everything else the standard rate. */
export const COMMISSION_BPS = { buyout: 1500, standard: 1000 } as const;

/** A split must be whole percentages that add up to 100, every key known, no goal over its cap. */
export function checkSplit<K extends string>(split: Record<string, unknown>, keys: readonly K[], caps: Partial<Record<K, number>> = {}): Record<K, number> {
  const out = {} as Record<K, number>;
  for (const k of Object.keys(split)) if (!keys.includes(k as K)) throw new MarketingError(`Unknown item: ${k}`);
  for (const k of keys) {
    const v = Number(split[k] ?? 0);
    if (!Number.isInteger(v) || v < 0 || v > 100) throw new MarketingError("Shares are whole percentages from 0 to 100");
    const cap = caps[k];
    if (cap !== undefined && v > cap) throw new MarketingError(`${k} can't be more than ${cap}% of the budget`);
    out[k] = v;
  }
  const total = keys.reduce((t, k) => t + out[k], 0);
  if (total !== 100) throw new MarketingError(`Shares add up to ${total}%, not 100%`);
  return out;
}

/** Spend per channel or goal in cents, rounded so the parts add up to the budget exactly. */
export function allocate<K extends string>(budgetCents: number, split: Record<K, number>): Record<K, number> {
  const keys = Object.keys(split) as K[], out = {} as Record<K, number>;
  let used = 0;
  keys.forEach((k, i) => { out[k] = i === keys.length - 1 ? budgetCents - used : Math.floor((budgetCents * split[k]) / 100); used += out[k]; });
  return out;
}

/** Return on ad spend: revenue booked per euro spent, to two places; null when nothing was spent. */
export const roas = (spendCents: number, revenueCents: number) => (spendCents > 0 ? Math.round((revenueCents / spendCents) * 100) / 100 : null);

/**
 * The weekly rebalance: move up to MAX_WEEKLY_SHIFT points from the channel with the lowest ROAS to the one with
 * the highest, but only when both have a week of spend and the best is clearly better (at least 20% higher ROAS).
 * Never takes a channel below 0 or touches channels with no data. Returns the new split and what moved.
 */
export function rebalance(split: Record<AdChannel, number>, weekRoas: Partial<Record<AdChannel, number | null>>, maxShift = MAX_WEEKLY_SHIFT) {
  const known = (Object.keys(split) as AdChannel[]).filter((c) => typeof weekRoas[c] === "number" && split[c] > 0);
  if (known.length < 2) return { split, moved: 0, from: null as AdChannel | null, to: null as AdChannel | null, reason: "Not enough spend data yet" };
  const sorted = [...known].sort((a, b) => (weekRoas[a] as number) - (weekRoas[b] as number));
  const from = sorted[0], to = sorted[sorted.length - 1], lo = weekRoas[from] as number, hi = weekRoas[to] as number;
  if (hi < lo * 1.2 || hi <= 0) return { split, moved: 0, from: null, to: null, reason: "No channel is clearly ahead" };
  const moved = Math.min(maxShift, split[from]);
  return { split: { ...split, [from]: split[from] - moved, [to]: split[to] + moved }, moved, from, to, reason: `${to} returned ${hi}× against ${lo}× for ${from}` };
}

/** A partner's booking code: their name in capitals, letters and digits only, plus a number to keep it unique. */
export function partnerCode(name: string, taken: string[]) {
  const base = name.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8) || "PARTNER";
  for (let n = 1; n < 1000; n++) if (!taken.includes(base + n)) return base + n;
  throw new MarketingError("Too many partners with that name");
}

/** Commission on a booking credited to a partner: 15% on buyouts and wedding blocks, 10% otherwise; whole cents, rounded half-up. */
export const commission = (bookingNetCents: number, buyout: boolean) => Math.floor((bookingNetCents * (buyout ? COMMISSION_BPS.buyout : COMMISSION_BPS.standard) + 5000) / 10000);
