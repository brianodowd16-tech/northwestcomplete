import { MockProvider } from "@round/core";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { saveEvent } from "./events";
import { pool, systemDb } from "./index";
import * as t from "./schema";
import { seed } from "./seed";
import * as svc from "./services";
import { resetDatabase } from "./setup";
import * as T from "./tickets";

process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? "postgres://round:round@localhost:5432/round_test";
const provider = new MockProvider();
let mj: svc.Venue, guest: svc.Customer, boss: svc.Staff, eventId: string, at: Date;

beforeAll(async () => {
  await seed(await resetDatabase());
  mj = await svc.venueBySlug("mj-oconnors");
  guest = await svc.createCustomer({ phone: "+353871117501", name: "Aoife Byrne", email: "aoife@x.ie", dateOfBirth: "1991-01-01", marketingConsent: false });
  boss = (await svc.staffByEmail("staff@mjoconnors.example"))!;
  const day = new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10);
  const e = await saveEvent(mj, { kind: "music", title: "Christmas party night", startsLocal: `${day}T20:00`, durationMins: 240 });
  eventId = e.id;
  at = e.startsAt;
});
afterAll(() => pool().end());

const pay = async (orderId: string) => {
  const [o] = await systemDb().select().from(t.orders).where(eq(t.orders.id, orderId));
  const { rawBody, headers } = provider.simulatePayment(o.providerOrderId!);
  await svc.handleWebhook(provider, rawBody, headers, mj);
};

describe("event tickets", () => {
  it("sells tickets with admission, food and drinks lines, released on the verified payment", async () => {
    await expect(T.buyTickets(mj, guest, { eventId, occursAt: at, qty: 2, idempotencyKey: "tk-0001-aaaa" }, provider, "https://app.test")).rejects.toThrow(/aren't on sale/);
    await T.setTicketing(mj, boss, eventId, { capacity: 3, priceCents: 4500, foodCents: 2500, drinksCents: 700 });
    await expect(T.buyTickets(mj, guest, { eventId, occursAt: new Date(at.getTime() + 3_600_000), qty: 1, idempotencyKey: "tk-0002-aaaa" }, provider, "https://app.test")).rejects.toThrow(/upcoming date/);
    const r = await T.buyTickets(mj, guest, { eventId, occursAt: at, qty: 2, idempotencyKey: "tk-0003-aaaa" }, provider, "https://app.test");
    const lines = await systemDb().select().from(t.orderLine).where(eq(t.orderLine.orderId, r.orderId));
    expect(lines.map((l) => [l.name, l.grossCents, l.vatRate]).sort()).toEqual([["Ticket: Christmas party night (admission)", 2600, 9], ["Ticket: Christmas party night (drinks)", 1400, 23], ["Ticket: Christmas party night (food)", 5000, 9]]);
    expect(await T.ticketsAvailable(mj, eventId, at)).toBe(1); // held while paying
    await expect(T.buyTickets(mj, guest, { eventId, occursAt: at, qty: 2, idempotencyKey: "tk-0004-aaaa" }, provider, "https://app.test")).rejects.toThrow(/Only 1 ticket left/);
    await pay(r.orderId);
    const [o] = await systemDb().select().from(t.orders).where(eq(t.orders.id, r.orderId));
    expect(o).toMatchObject({ status: "paid", grossCents: 9000, rewardableCents: 0 });
    expect((await systemDb().select().from(t.docket).where(eq(t.docket.orderId, r.orderId))).length).toBe(0);
    const mine = await T.myTickets(mj, guest.id);
    expect(mine[0].ticket).toMatchObject({ status: "paid", qty: 2 });
    const code = mine[0].ticket.code;
    expect((await T.doorList(mj, eventId, at))[0].name).toBe("Aoife B.");
    await T.checkInTicket(mj, boss, code.toLowerCase());
    await expect(T.checkInTicket(mj, boss, code)).rejects.toThrow(/Already checked in/);
  });

  it("refunds only before the event, at the provider first, and puts tickets back on sale", async () => {
    const [tk] = await T.ticketSales(mj, eventId);
    await expect(T.refundTickets(mj, boss, tk.id, provider, new Date(at.getTime() + 60_000))).rejects.toThrow(/has started/);
    await T.refundTickets(mj, boss, tk.id, provider);
    const [o] = await systemDb().select().from(t.orders).where(eq(t.orders.id, tk.orderId));
    expect(o).toMatchObject({ status: "refunded", refundedCents: 9000 });
    expect(await T.ticketsAvailable(mj, eventId, at)).toBe(3);
  });
});
