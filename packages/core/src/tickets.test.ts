import { describe, expect, it } from "vitest";
import { canRefundTicket, checkTicketing, ticketCode, ticketLines, ticketsLeft } from "./tickets";

describe("event tickets", () => {
  it("splits a ticket per head: admission 9%, food 9%, drinks 23%", () => {
    const l = ticketLines("Christmas party", { priceCents: 4500, foodCents: 2500, drinksCents: 700 }, 2);
    expect(l.map((x) => [x.name, x.unitPriceCents, x.grossCents, x.vatRate, x.vatCents, x.containsAlcohol])).toEqual([
      ["Ticket: Christmas party (admission)", 1300, 2600, 9, 215, false],
      ["Ticket: Christmas party (food)", 2500, 5000, 9, 413, false],
      ["Ticket: Christmas party (drinks)", 700, 1400, 23, 262, true],
    ]);
    expect(l.reduce((s, x) => s + x.grossCents, 0)).toBe(9000);
    expect(ticketLines("Trad night", { priceCents: 1000, foodCents: 0, drinksCents: 0 }, 1)).toHaveLength(1);
    expect(() => ticketLines("x", { priceCents: 1000, foodCents: 0, drinksCents: 0 }, 11)).toThrow(/1 to 10/);
  });
  it("checks the set-up", () => {
    expect(() => checkTicketing({ priceCents: 2000, drinksCents: 1500, foodCents: 1000, capacity: 50 })).toThrow(/more than the ticket price/);
    expect(() => checkTicketing({ priceCents: 2000, drinksCents: 0, foodCents: 0, capacity: 0 })).toThrow(/how many/);
    expect(checkTicketing({ priceCents: 2000, drinksCents: 500, foodCents: 0, capacity: 80 }).capacity).toBe(80);
  });
  it("counts paid tickets and recent checkouts against capacity", () => {
    const now = new Date("2026-12-02T20:00:00Z");
    expect(ticketsLeft(10, [{ qty: 4, status: "paid", createdAt: now }, { qty: 2, status: "pending", createdAt: new Date(now.getTime() - 10 * 60_000) }, { qty: 3, status: "pending", createdAt: new Date(now.getTime() - 40 * 60_000) }, { qty: 1, status: "refunded", createdAt: now }], now)).toBe(4);
  });
  it("refunds only before the event, and makes readable codes", () => {
    expect(canRefundTicket(new Date("2026-12-05T20:00:00Z"), new Date("2026-12-05T19:59:00Z"))).toBe(true);
    expect(canRefundTicket(new Date("2026-12-05T20:00:00Z"), new Date("2026-12-05T20:00:00Z"))).toBe(false);
    expect(ticketCode(Buffer.from([0, 1, 2, 3, 4, 5, 6, 7]))).toBe("ABCDEFGH");
  });
});
