/**
 * Event tickets, as decided by Complete's accountant (Dec 2026):
 * - admission is 9%; a ticket that includes food or drink is split per head: drinks at 23%, food at
 *   9% (the food rate Complete uses), the rest admission at 9%; each part is its own line.
 * - it's a sale on the day it's paid (like party deposits), VAT on receipt.
 * - a refund reverses the sale and its VAT the day it's refunded, and only before the event starts;
 *   a no-show keeps the sale.
 */
import { vatFromGross } from "./money";

export class TicketError extends Error {}

export const MAX_TICKETS_PER_ORDER = 10;

export interface Ticketing { priceCents: number; drinksCents: number; foodCents: number; capacity: number }

/** A manager's ticket set-up for an event: the parts must fit inside the price. */
export function checkTicketing(t: Ticketing) {
  const n = (x: number) => Number.isInteger(x) && x >= 0;
  if (!n(t.priceCents) || t.priceCents < 100) throw new TicketError("Set a ticket price of at least €1");
  if (!n(t.drinksCents) || !n(t.foodCents)) throw new TicketError("Check the drinks and food amounts");
  if (t.drinksCents + t.foodCents > t.priceCents) throw new TicketError("Drinks and food can't add up to more than the ticket price");
  if (!Number.isInteger(t.capacity) || t.capacity < 1 || t.capacity > 5000) throw new TicketError("Set how many tickets there are (1 to 5,000)");
  return t;
}

/** The order lines for qty tickets: admission 9%, food 9%, drinks 23% (parts with nothing are left out). */
export function ticketLines(title: string, t: Pick<Ticketing, "priceCents" | "drinksCents" | "foodCents">, qty: number) {
  if (!Number.isInteger(qty) || qty < 1 || qty > MAX_TICKETS_PER_ORDER) throw new TicketError(`Choose 1 to ${MAX_TICKETS_PER_ORDER} tickets`);
  const admission = t.priceCents - t.drinksCents - t.foodCents;
  const parts: { part: string; unit: number; vatRate: 9 | 23 }[] = [
    { part: "admission", unit: admission, vatRate: 9 },
    { part: "food", unit: t.foodCents, vatRate: 9 },
    { part: "drinks", unit: t.drinksCents, vatRate: 23 },
  ];
  return parts.filter((p) => p.unit > 0).map((p) => {
    const grossCents = p.unit * qty;
    return { name: `Ticket: ${title} (${p.part})`.slice(0, 140), qty, unitPriceCents: p.unit, grossCents, vatRate: p.vatRate, vatCents: vatFromGross(grossCents, p.vatRate), containsAlcohol: p.part === "drinks" };
  });
}

/** Tickets left, counting paid ones and checkouts still in progress (held 30 minutes). */
export function ticketsLeft(capacity: number, sold: { qty: number; status: string; createdAt: Date }[], now = new Date()) {
  const held = sold.filter((s) => s.status === "paid" || (s.status === "pending" && now.getTime() - s.createdAt.getTime() < 30 * 60_000));
  return Math.max(0, capacity - held.reduce((n, s) => n + s.qty, 0));
}

/** Refunds only before the event starts. */
export function canRefundTicket(occursAt: Date, now = new Date()) {
  return now.getTime() < occursAt.getTime();
}

/** A short code for the door: no 0/O or 1/I. */
export function ticketCode(random: Buffer) {
  const A = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  return Array.from(random.subarray(0, 8), (b) => A[b % A.length]).join("");
}
