// Event tickets bought in the app. Rules (VAT split, refunds) live in @round/core (tickets.ts).
import { canRefundTicket, checkTicketing, occurrences, ticketCode, ticketLines, ticketsLeft, TicketError, type PaymentProvider } from "@round/core";
import { randomBytes } from "node:crypto";
import { and, asc, desc, eq, gte, inArray, sql } from "drizzle-orm";
import { publish, topics, withTenant } from "./index";
import * as t from "./schema";
import { ensureMembership, Forbidden, NotFound, startCheckout, type Customer, type Staff, type Venue } from "./services";

const isManager = (s: Staff) => s.role === "admin";

/** A manager turns online tickets on for an event (price = the event's entry price) or off (capacity null). */
export async function setTicketing(venue: Venue, manager: Staff, eventId: string, input: { capacity: number | null; priceCents: number; drinksCents: number; foodCents: number }) {
  if (!isManager(manager)) throw new Forbidden("Only a manager can set up tickets");
  const values = input.capacity == null
    ? { ticketCapacity: null, ticketDrinksCents: 0, ticketFoodCents: 0 }
    : (() => { const c = checkTicketing({ priceCents: input.priceCents, drinksCents: input.drinksCents, foodCents: input.foodCents, capacity: input.capacity }); return { coverCents: c.priceCents, ticketCapacity: c.capacity, ticketDrinksCents: c.drinksCents, ticketFoodCents: c.foodCents }; })();
  const [row] = await withTenant(venue.tenantId, (tx) => tx.update(t.venueEvent).set(values).where(and(eq(t.venueEvent.id, eventId), eq(t.venueEvent.venueId, venue.id))).returning());
  if (!row) throw new NotFound("Event not found");
  return row;
}

async function eventFor(venue: Venue, eventId: string) {
  const [e] = await withTenant(venue.tenantId, (tx) => tx.select().from(t.venueEvent).where(and(eq(t.venueEvent.id, eventId), eq(t.venueEvent.venueId, venue.id))));
  if (!e) throw new NotFound("Event not found");
  return e;
}

/** Is occursAt really one of this event's dates? (weekly events keep their local time) */
function isOccurrence(e: typeof t.venueEvent.$inferSelect, occursAt: Date, tz: string) {
  return occurrences([{ ...e, repeatUntil: e.repeatUntil ?? null }], new Date(occursAt.getTime() - 60_000), new Date(occursAt.getTime() + 60_000), tz).some((o) => o.start.getTime() === occursAt.getTime());
}

/** Tickets left for one date of an event. */
export async function ticketsAvailable(venue: Venue, eventId: string, occursAt: Date) {
  const e = await eventFor(venue, eventId);
  if (!e.ticketCapacity) return 0;
  const sold = await withTenant(venue.tenantId, (tx) => tx.select({ qty: t.eventTicket.qty, status: t.eventTicket.status, createdAt: t.eventTicket.createdAt }).from(t.eventTicket).where(and(eq(t.eventTicket.eventId, eventId), eq(t.eventTicket.occursAt, occursAt))));
  return ticketsLeft(e.ticketCapacity, sold);
}

/**
 * A guest buys tickets: an order with the admission, food and drinks lines (9/9/23%), paid through the
 * venue's own checkout. Tickets are held 30 minutes while paying and count only once the payment is
 * verified. No loyalty on tickets; no dockets.
 */
export async function buyTickets(venue: Venue, customer: Customer, input: { eventId: string; occursAt: Date; qty: number; idempotencyKey: string }, provider: PaymentProvider, appUrl: string) {
  if (venue.status === "suspended") throw new Forbidden(`${venue.name} isn't selling tickets right now`);
  const e = await eventFor(venue, input.eventId);
  if (!e.ticketCapacity || !e.coverCents) throw new TicketError("Tickets aren't on sale for this event");
  if (!(input.occursAt instanceof Date) || input.occursAt.getTime() <= Date.now() || !isOccurrence(e, input.occursAt, venue.timezone)) throw new TicketError("Choose an upcoming date for this event");
  const lines = ticketLines(e.title, { priceCents: e.coverCents, drinksCents: e.ticketDrinksCents, foodCents: e.ticketFoodCents }, Number(input.qty));
  const key = `ticket:${String(input.idempotencyKey ?? "").slice(0, 80)}`;
  if (key.length < 15) throw new TicketError("Missing request key");
  const m = await ensureMembership(venue, customer.id);
  const res = await withTenant(venue.tenantId, async (tx) => {
    const [dupe] = await tx.select().from(t.orders).where(eq(t.orders.idempotencyKey, key));
    if (dupe) return dupe;
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${"tickets:" + e.id + ":" + input.occursAt.toISOString()}))`);
    const sold = await tx.select({ qty: t.eventTicket.qty, status: t.eventTicket.status, createdAt: t.eventTicket.createdAt }).from(t.eventTicket).where(and(eq(t.eventTicket.eventId, e.id), eq(t.eventTicket.occursAt, input.occursAt)));
    const left = ticketsLeft(e.ticketCapacity!, sold);
    if (left < lines[0].qty) throw new TicketError(left ? `Only ${left} ticket${left > 1 ? "s" : ""} left` : "Sold out");
    const gross = lines.reduce((s, l) => s + l.grossCents, 0);
    const [order] = await tx.insert(t.orders).values({
      tenantId: venue.tenantId, venueId: venue.id, channel: "collect", customerId: customer.id, membershipId: m.id, status: "pending_payment",
      grossCents: gross, vat9Cents: lines.filter((l) => l.vatRate === 9).reduce((s, l) => s + l.vatCents, 0), vat23Cents: lines.filter((l) => l.vatRate === 23).reduce((s, l) => s + l.vatCents, 0),
      amountPaidCents: gross, rewardableCents: 0, provider: provider.name, idempotencyKey: key,
    }).returning();
    await tx.insert(t.orderLine).values(lines.map((l) => ({ tenantId: venue.tenantId, orderId: order.id, menuItemId: null, name: l.name, qty: l.qty, unitPriceCents: l.unitPriceCents, grossCents: l.grossCents, vatRate: l.vatRate, vatCents: l.vatCents, station: "bar" as const, containsAlcohol: l.containsAlcohol })));
    await tx.insert(t.eventTicket).values({ tenantId: venue.tenantId, venueId: venue.id, eventId: e.id, occursAt: input.occursAt, customerId: customer.id, orderId: order.id, qty: lines[0].qty, code: ticketCode(randomBytes(8)) });
    return order;
  });
  if (res.status !== "pending_payment") return { orderId: res.id, checkout: null };
  if (res.providerToken) return { orderId: res.id, checkout: { provider: provider.name, token: res.providerToken, publicKey: provider.publicKey, redirect: null } };
  const c = await startCheckout(venue, customer, res, provider, appUrl);
  return { orderId: res.id, checkout: c.checkout };
}

/** The guest's own tickets at this venue (upcoming first). */
export async function myTickets(venue: Venue, customerId: string) {
  return withTenant(venue.tenantId, (tx) =>
    tx.select({ ticket: t.eventTicket, title: t.venueEvent.title }).from(t.eventTicket).innerJoin(t.venueEvent, eq(t.venueEvent.id, t.eventTicket.eventId))
      .where(and(eq(t.eventTicket.venueId, venue.id), eq(t.eventTicket.customerId, customerId), inArray(t.eventTicket.status, ["paid", "refunded"]), gte(t.eventTicket.occursAt, new Date(Date.now() - 6 * 3_600_000))))
      .orderBy(asc(t.eventTicket.occursAt)),
  );
}

/** Door list for one date: paid tickets, who's in. Only first name and initial (staff check the code). */
export async function doorList(venue: Venue, eventId: string, occursAt: Date) {
  return withTenant(venue.tenantId, async (tx) => {
    const rows = await tx.select({ ticket: t.eventTicket, name: t.customer.name }).from(t.eventTicket).innerJoin(t.customer, eq(t.customer.id, t.eventTicket.customerId))
      .where(and(eq(t.eventTicket.eventId, eventId), eq(t.eventTicket.occursAt, occursAt), eq(t.eventTicket.venueId, venue.id), eq(t.eventTicket.status, "paid"))).orderBy(desc(t.eventTicket.createdAt));
    return rows.map(({ ticket, name }) => { const [f, ...r] = name.split(" "); return { ...ticket, name: `${f} ${r.length ? r[r.length - 1][0] + "." : ""}`.trim() }; });
  });
}

/** Staff check a ticket in at the door by its code: once only. */
export async function checkInTicket(venue: Venue, staff: Staff, code: string) {
  if (staff.venueId !== venue.id) throw new Forbidden("Not your venue");
  return withTenant(venue.tenantId, async (tx) => {
    const [tk] = await tx.select().from(t.eventTicket).where(and(eq(t.eventTicket.venueId, venue.id), eq(t.eventTicket.code, String(code ?? "").trim().toUpperCase())));
    if (!tk || tk.status !== "paid") throw new TicketError("No paid ticket with that code");
    if (tk.checkedInAt) throw new TicketError(`Already checked in at ${tk.checkedInAt.toLocaleTimeString("en-IE", { hour: "2-digit", minute: "2-digit", timeZone: venue.timezone })}`);
    await tx.update(t.eventTicket).set({ checkedInAt: new Date() }).where(eq(t.eventTicket.id, tk.id));
    return tk;
  });
}

/**
 * A manager refunds tickets, only before the event starts: at the provider first, then the order is
 * refunded (reversing the sale and its VAT on the day) and the tickets go back on sale.
 */
export async function refundTickets(venue: Venue, manager: Staff, ticketId: string, provider: PaymentProvider, now = new Date()) {
  if (!isManager(manager) || manager.venueId !== venue.id) throw new Forbidden("Only a manager can refund tickets");
  const [tk] = await withTenant(venue.tenantId, (tx) => tx.select().from(t.eventTicket).where(and(eq(t.eventTicket.id, ticketId), eq(t.eventTicket.venueId, venue.id))));
  if (!tk || tk.status !== "paid") throw new TicketError("Only paid tickets can be refunded");
  if (!canRefundTicket(tk.occursAt, now)) throw new TicketError("The event has started: tickets can't be refunded now");
  const [o] = await withTenant(venue.tenantId, (tx) => tx.select().from(t.orders).where(eq(t.orders.id, tk.orderId)));
  if (o?.status === "paid" && o.providerOrderId && o.amountPaidCents > 0) await provider.refund({ providerOrderId: o.providerOrderId, txnRef: o.providerTxnRef, amountCents: o.amountPaidCents }, "Event tickets refunded");
  await withTenant(venue.tenantId, async (tx) => {
    await tx.update(t.orders).set({ status: "refunded", refundedCents: sql`${t.orders.amountPaidCents}`, refundedAt: now }).where(and(eq(t.orders.id, tk.orderId), eq(t.orders.status, "paid")));
    await tx.update(t.eventTicket).set({ status: "refunded" }).where(eq(t.eventTicket.id, tk.id));
    await tx.insert(t.auditLog).values({ tenantId: venue.tenantId, actor: `staff:${manager.id}`, action: "ticket_refund", entity: `ticket:${tk.id}`, detail: { qty: tk.qty, orderId: tk.orderId } });
    await publish(tx, topics.order(tk.orderId), { kind: "order" });
  });
}

/** Upcoming paid tickets for an event, for the manager (first name and initial only). */
export async function ticketSales(venue: Venue, eventId: string, now = new Date()) {
  return withTenant(venue.tenantId, async (tx) => {
    const rows = await tx.select({ ticket: t.eventTicket, name: t.customer.name }).from(t.eventTicket).innerJoin(t.customer, eq(t.customer.id, t.eventTicket.customerId))
      .where(and(eq(t.eventTicket.venueId, venue.id), eq(t.eventTicket.eventId, eventId), eq(t.eventTicket.status, "paid"), gte(t.eventTicket.occursAt, new Date(now.getTime() - 6 * 3_600_000)))).orderBy(asc(t.eventTicket.occursAt));
    return rows.map(({ ticket, name }) => { const [f, ...r] = name.split(" "); return { ...ticket, name: `${f} ${r.length ? r[r.length - 1][0] + "." : ""}`.trim() }; });
  });
}
