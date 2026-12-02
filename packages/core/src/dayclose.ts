/**
 * End of day: every business unit (venue) counts its cash drawers, checks its card terminal and the
 * app's online payments, checks room charges reached the PMS, settles open tabs, explains any variance,
 * and a manager signs the day off with the lodgement for the bank. Nothing here moves money.
 */
import type { AlertSpec } from "./platform";

export class DayCloseError extends Error {}

/** Euro notes and coins, in cents, largest first. */
export const DENOMS = [20000, 10000, 5000, 2000, 1000, 500, 200, 100, 50, 20, 10, 5, 2, 1] as const;
export const denomLabel = (c: number) => (c >= 500 ? `€${c / 100}` : c >= 100 ? `€${c / 100} coin` : `${c}c`);
/** A difference within this is fine; anything bigger needs a reason before the day can close. */
export const TOLERANCE_CENTS = 200;

/** Totals a count by denomination ({ "2000": 3 } = three €20 notes). Counts must be whole and not negative. */
export function countCash(count: Record<string, number | string | undefined>) {
  let cents = 0;
  for (const d of DENOMS) {
    const n = Number(count[String(d)] ?? 0);
    if (!Number.isInteger(n) || n < 0 || n > 100_000) throw new DayCloseError(`Check the count of ${denomLabel(d)}`);
    cents += n * d;
  }
  return cents;
}

export interface CloseFacts {
  cash: { floatCents: number; salesCents: number; refundsCents: number; paidOutCents: number; countedCents: number; drawers: number };
  /** till card sales Complete recorded, what the terminal (or myPOS's own report) says, null if not entered */
  card: { completeCents: number; terminalCents: number | null; fromReport: boolean };
  app: { orders: number; paidCents: number; tipsCents: number; providerCheck: "match" | "mismatch" | "not_checked" };
  room: { cents: number; orders: number; pms: "posted" | "failed" | "manual" | "none" };
  openTabs: number;
  stuckPayments: number;
  reasons: { cash?: string | null; card?: string | null };
}

export type CheckStatus = "ok" | "warn" | "block";
export interface CloseCheck { key: string; label: string; status: CheckStatus; detail: string }

const eur = (c: number) => `${c < 0 ? "−" : ""}€${(Math.abs(c) / 100).toFixed(2)}`;
const explained = (r?: string | null) => (r ?? "").trim().length >= 3;

/** Expected cash in the drawers: floats plus cash taken, less cash refunds and paid-outs. */
export const expectedCash = (c: CloseFacts["cash"]) => c.floatCents + c.salesCents - c.refundsCents - c.paidOutCents;

/** Every check for one unit's day, in the order staff do them. Blocks stop the close; warnings don't. */
export function closeChecks(f: CloseFacts): CloseCheck[] {
  const out: CloseCheck[] = [];
  out.push(f.openTabs ? { key: "tabs", label: "Open tabs", status: "block", detail: `${f.openTabs} still open: settle or transfer them on the Till` } : { key: "tabs", label: "Open tabs", status: "ok", detail: "All tabs settled" });
  const exp = expectedCash(f.cash), varC = f.cash.countedCents - exp;
  if (!f.cash.drawers) out.push({ key: "cash", label: "Cash drawers", status: f.cash.salesCents || f.cash.floatCents ? "block" : "ok", detail: f.cash.salesCents ? `Count the drawers: ${eur(exp)} expected` : "No cash taken today" });
  else if (Math.abs(varC) <= TOLERANCE_CENTS) out.push({ key: "cash", label: "Cash drawers", status: "ok", detail: `Counted ${eur(f.cash.countedCents)}, expected ${eur(exp)}${varC ? ` (${varC > 0 ? "over" : "short"} ${eur(Math.abs(varC))})` : ": spot on"}` });
  else out.push({ key: "cash", label: "Cash drawers", status: explained(f.reasons.cash) ? "warn" : "block", detail: `${varC > 0 ? "Over" : "Short"} by ${eur(Math.abs(varC))} (counted ${eur(f.cash.countedCents)}, expected ${eur(exp)})${explained(f.reasons.cash) ? `: ${f.reasons.cash!.trim()}` : ": give a reason"}` });
  if (f.card.terminalCents == null) out.push({ key: "card", label: "Card terminal", status: f.card.completeCents ? "block" : "ok", detail: f.card.completeCents ? `Enter the terminal's end-of-day total: Complete has ${eur(f.card.completeCents)}` : "No card sales on the till today" });
  else {
    const d = f.card.terminalCents - f.card.completeCents;
    out.push(Math.abs(d) <= TOLERANCE_CENTS
      ? { key: "card", label: "Card terminal", status: "ok", detail: `${f.card.fromReport ? "myPOS report" : "Terminal"} ${eur(f.card.terminalCents)} matches the till` }
      : { key: "card", label: "Card terminal", status: explained(f.reasons.card) ? "warn" : "block", detail: `${f.card.fromReport ? "myPOS report" : "Terminal"} ${eur(f.card.terminalCents)}, till ${eur(f.card.completeCents)} (${eur(d)})${explained(f.reasons.card) ? `: ${f.reasons.card!.trim()}` : ": give a reason"}` });
  }
  out.push(f.app.orders === 0 ? { key: "app", label: "App payments", status: "ok", detail: "No app orders" }
    : f.app.providerCheck === "mismatch" ? { key: "app", label: "App payments", status: "warn", detail: `${eur(f.app.paidCents)} from ${f.app.orders} orders doesn't match the payment provider's report: see Integrations` }
    : { key: "app", label: "App payments", status: "ok", detail: `${eur(f.app.paidCents)} from ${f.app.orders} orders${f.app.providerCheck === "match" ? ", matches the provider" : ", paid on verified notifications"}${f.app.tipsCents ? ` (tips ${eur(f.app.tipsCents)})` : ""}` });
  if (f.room.orders) out.push(f.room.pms === "failed" ? { key: "room", label: "Room charges", status: "warn", detail: `${eur(f.room.cents)} on ${f.room.orders} bills: some didn't reach the PMS, post them by hand` } : { key: "room", label: "Room charges", status: "ok", detail: `${eur(f.room.cents)} on ${f.room.orders} bills${f.room.pms === "posted" ? ", posted to Mews" : f.room.pms === "manual" ? ", sent to the PMS address" : ""}` });
  if (f.stuckPayments) out.push({ key: "stuck", label: "Payments not confirmed", status: "warn", detail: `${f.stuckPayments} app order${f.stuckPayments > 1 ? "s" : ""} waiting on the provider: Complete re-checks every minute` });
  return out;
}

/** Throws with what's left to do if any check blocks. */
export function assertCanClose(checks: CloseCheck[]) {
  const b = checks.filter((c) => c.status === "block");
  if (b.length) throw new DayCloseError(`Before closing: ${b.map((c) => `${c.label.toLowerCase()} (${c.detail})`).join("; ")}`);
}

/** Cash to bank: what was counted, less the float left for tomorrow. */
export function lodgement(countedCents: number, nextFloatCents: number) {
  if (nextFloatCents < 0 || nextFloatCents > countedCents) throw new DayCloseError("The float to keep can't be more than the cash counted");
  return countedCents - nextFloatCents;
}

/** A bank credit that looks like this lodgement: same amount, within 7 days after the trading day. */
export function lodgementMatch<T extends { date: string; amountCents: number }>(date: string, cents: number, lines: T[]) {
  if (cents <= 0) return null;
  const end = new Date(Date.parse(date + "T12:00:00Z") + 7 * 86_400_000).toISOString().slice(0, 10);
  return lines.filter((l) => l.amountCents === cents && l.date >= date && l.date <= end).sort((a, b) => a.date.localeCompare(b.date))[0] ?? null;
}

/** Managers hear once if yesterday (with sales) isn't closed by midday. */
export function closeAlerts(slug: string, yesterday: { date: string; hadSales: boolean; closed: boolean }, localHour: number): AlertSpec[] {
  if (!yesterday.hadSales || yesterday.closed || localHour < 12) return [];
  return [{ key: `close:${yesterday.date}`, severity: "warn", title: "Yesterday's day close isn't done", detail: "Count the cash, check the card terminal and sign the day off.", href: `/office/${slug}/close?d=${yesterday.date}` }];
}
