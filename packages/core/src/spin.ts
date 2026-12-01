/**
 * The daily spin: a free slot machine for loyalty points, once per guest per venue per day.
 * Nothing is staked or bought and every spin wins, so it's a loyalty perk, not gambling. The server
 * decides the prize before the reels move (the animation only shows it). Symbols are food, music and
 * luck: never drinks (alcohol marketing rules). Points can't be spent on alcohol, as with all loyalty.
 */
export class SpinError extends Error {}

export const SPIN_PRIZES = [
  { points: 5, weight: 45, symbol: "🍀" },
  { points: 10, weight: 30, symbol: "🎵" },
  { points: 20, weight: 15, symbol: "🍔" },
  { points: 50, weight: 8, symbol: "⭐" },
  { points: 100, weight: 2, symbol: "💎" },
] as const;

export const SPIN_SYMBOLS = SPIN_PRIZES.map((p) => p.symbol);
const TOTAL = SPIN_PRIZES.reduce((s, p) => s + p.weight, 0);

/** Average points per spin, for the venue to see what the perk costs (14.25 with the default table). */
export const SPIN_AVERAGE = SPIN_PRIZES.reduce((s, p) => s + (p.points * p.weight) / TOTAL, 0);

/** Picks a prize from a uniform number in [0, 1). The reels land on three of the prize's symbol. */
export function drawSpin(r: number) {
  if (!(r >= 0 && r < 1)) throw new SpinError("Bad random number");
  let x = r * TOTAL;
  for (const p of SPIN_PRIZES) {
    if (x < p.weight) return { points: p.points, reels: [p.symbol, p.symbol, p.symbol] };
    x -= p.weight;
  }
  const last = SPIN_PRIZES[SPIN_PRIZES.length - 1];
  return { points: last.points, reels: [last.symbol, last.symbol, last.symbol] };
}
