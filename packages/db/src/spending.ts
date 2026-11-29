import { BooksError, CHART, DEFAULT_UNITS, NO_VAT_BACK, classifyPurchase, localDate, type Account } from "@round/core";
import { and, eq, gte, inArray, isNotNull, lte } from "drizzle-orm";
import { systemDb, withTenant } from "./index";
import { assertUnlocked } from "./ledger";
import * as t from "./schema";
import type { Staff, Venue } from "./services";

/**
 * Business spending. People who buy for a business are linked to it; when they pay for something at any venue on
 * Complete and tick "business purchase", the seller's digital VAT receipt becomes a bill in the buyer's Books
 * (classified, VAT treated, tracked to a business unit) and matches the card line in the bank. Anything bought
 * elsewhere is a receipt photo read by Claude.
 */

export const unitsOf = (v: Pick<Venue, "businessUnits">) => (v.businessUnits?.length ? v.businessUnits : DEFAULT_UNITS);

export async function setUnits(venue: Venue, units: string[]) {
  const clean = [...new Set(units.map((u) => u.trim().slice(0, 30)).filter(Boolean))].slice(0, 20);
  if (!clean.length) throw new BooksError("Add at least one business unit");
  await withTenant(venue.tenantId, (tx) => tx.update(t.venue).set({ businessUnits: clean }).where(eq(t.venue.id, venue.id)));
}

const cleanUnit = (venue: Pick<Venue, "businessUnits">, u?: string | null) => (u && unitsOf(venue).includes(u) ? u : null);

// ---------------------------------------------------------------- who spends for the business

export async function spendLinks(venue: Venue) {
  return withTenant(venue.tenantId, async (tx) => {
    const links = await tx.select().from(t.spendLink).where(eq(t.spendLink.venueId, venue.id));
    const cs = links.length ? await systemDb().select({ id: t.customer.id, name: t.customer.name, phone: t.customer.phone }).from(t.customer).where(inArray(t.customer.id, links.map((l) => l.customerId))) : [];
    return links.map((l) => ({ ...l, person: cs.find((c) => c.id === l.customerId) }));
  });
}

/** Links someone's Complete account (by mobile number or email) so their business purchases come in automatically. */
export async function addSpendLink(venue: Venue, input: { contact: string; label?: string; paidWith: "company_card" | "own_money"; staffId?: string | null; defaultUnit?: string | null }) {
  const c = String(input.contact ?? "").trim();
  const digits = c.replace(/[^\d+]/g, "");
  const phone = digits.startsWith("+") ? digits : digits.startsWith("0") ? `+353${digits.slice(1)}` : digits;
  const [cust] = c.includes("@")
    ? await systemDb().select().from(t.customer).where(eq(t.customer.email, c.toLowerCase()))
    : await systemDb().select().from(t.customer).where(eq(t.customer.phone, phone));
  if (!cust) throw new BooksError("No Complete account with that mobile or email. Ask them to sign in at any venue on Complete first.");
  if (input.paidWith === "own_money" && !input.staffId) throw new BooksError("Pick the team member, so their own-money purchases are repaid to them");
  const values = { tenantId: venue.tenantId, venueId: venue.id, customerId: cust.id, staffId: input.staffId || null, label: String(input.label || cust.name).slice(0, 60), paidWith: input.paidWith, defaultUnit: cleanUnit(venue, input.defaultUnit), active: true };
  await withTenant(venue.tenantId, (tx) => tx.insert(t.spendLink).values(values).onConflictDoUpdate({ target: [t.spendLink.venueId, t.spendLink.customerId], set: values }));
}

export async function removeSpendLink(venue: Venue, id: string) {
  await withTenant(venue.tenantId, (tx) => tx.update(t.spendLink).set({ active: false }).where(and(eq(t.spendLink.id, id), eq(t.spendLink.venueId, venue.id))));
}

/** The businesses a guest can buy for, with their units (for the checkout toggle). */
export async function businessesFor(customerId: string) {
  const rows = await systemDb()
    .select({ l: t.spendLink, v: t.venue })
    .from(t.spendLink)
    .innerJoin(t.venue, eq(t.venue.id, t.spendLink.venueId))
    .where(and(eq(t.spendLink.customerId, customerId), eq(t.spendLink.active, true)));
  return rows.map((r) => ({ venueId: r.v.id, name: r.v.name, units: unitsOf(r.v), defaultUnit: r.l.defaultUnit, paidWith: r.l.paidWith }));
}

/** Checks a guest may buy for this business (used when the order is placed). */
export async function canSpendFor(customerId: string, venueId: string) {
  return (await businessesFor(customerId)).find((b) => b.venueId === venueId) ?? null;
}

// ---------------------------------------------------------------- digital receipts

/**
 * Called once an order is paid: if it was bought for a business, the seller's receipt becomes bills in the buyer's
 * Books, one per kind of cost. Idempotent by order. Meals, drinks and rooms are at full cost (no VAT back in Ireland).
 */
export async function bookBusinessPurchase(orderId: string) {
  const db = systemDb();
  const [o] = await db.select().from(t.orders).where(eq(t.orders.id, orderId));
  if (!o?.expenseVenueId || !o.customerId || o.status !== "paid") return 0;
  const [buyer] = await db.select().from(t.venue).where(eq(t.venue.id, o.expenseVenueId));
  const [link] = await db.select().from(t.spendLink).where(and(eq(t.spendLink.venueId, o.expenseVenueId), eq(t.spendLink.customerId, o.customerId), eq(t.spendLink.active, true)));
  if (!buyer || !link) return 0;
  const [seller] = await db.select().from(t.venue).where(eq(t.venue.id, o.venueId));
  const lines = await db.select().from(t.orderLine).where(eq(t.orderLine.orderId, o.id));
  const date = localDate(o.paidAt ?? new Date(), buyer.timezone);
  const parts = classifyPurchase(lines.map((l) => ({ name: l.name, grossCents: l.grossCents, vatCents: l.vatCents, vatRate: l.vatRate, station: l.menuItemId ? l.station : null })));
  // A tip goes with the meal (no VAT on tips).
  if (o.tipCents) {
    const meal = parts.find((p) => p.account === "6750");
    if (meal) meal.netCents += o.tipCents;
    else parts.push({ account: "6750", netCents: o.tipCents, vatCents: 0 });
  }
  const receipt = { seller: seller.name, sellerVat: seller.vatNumber, town: seller.town, order: o.number, paidAt: o.paidAt, lines: lines.map((l) => ({ name: l.name, qty: l.qty, grossCents: l.grossCents, vatRate: l.vatRate, vatCents: l.vatCents })), tipCents: o.tipCents, buyer: link.label };
  return withTenant(buyer.tenantId, async (tx) => {
    const done = await tx.select({ id: t.booksBill.id }).from(t.booksBill).where(and(eq(t.booksBill.venueId, buyer.id), eq(t.booksBill.sourceOrderId, o.id)));
    if (done.length) return 0;
    for (const p of parts)
      await tx.insert(t.booksBill).values({
        tenantId: buyer.tenantId, venueId: buyer.id, date, supplier: seller.name, account: p.account, netCents: p.netCents, vatRate: p.vatCents ? "23" : "0", vatCents: p.vatCents,
        claimStaffId: link.paidWith === "own_money" ? link.staffId : null, unit: cleanUnit(buyer, o.expenseUnit) ?? link.defaultUnit, sourceOrderId: o.id, receiptData: receipt,
        note: `Digital receipt #${o.number} · ${link.label}`,
      });
    return parts.length;
  });
}

/** A refunded business purchase: the bills are reversed (negative bills on the refund date). */
export async function reverseBusinessPurchase(orderId: string) {
  const db = systemDb();
  const [o] = await db.select().from(t.orders).where(eq(t.orders.id, orderId));
  if (!o?.expenseVenueId) return;
  const [buyer] = await db.select().from(t.venue).where(eq(t.venue.id, o.expenseVenueId));
  await withTenant(buyer.tenantId, async (tx) => {
    const bills = await tx.select().from(t.booksBill).where(and(eq(t.booksBill.venueId, buyer.id), eq(t.booksBill.sourceOrderId, o.id)));
    if (!bills.length || bills.some((b) => b.netCents < 0)) return;
    const date = localDate(o.refundedAt ?? new Date(), buyer.timezone);
    for (const b of bills) await tx.insert(t.booksBill).values({ ...b, id: undefined as never, date, netCents: -b.netCents, vatCents: -b.vatCents, paidAt: null, paidLineId: null, supplier: `Refund: ${b.supplier}`, note: `Refund of digital receipt` });
  });
}

// ---------------------------------------------------------------- receipts for card payments made elsewhere

export interface ReadInput { supplier: string; date: string | null; totalCents: number; vatRate: number; category: string }

/** The bill for a receipt photo: meals, drinks and rooms at full cost; anything else with its VAT taken out. */
export function receiptToBill(r: ReadInput) {
  const account = (r.category in CHART ? r.category : "6900") as Account;
  if (NO_VAT_BACK.includes(account)) return { account, netCents: r.totalCents, vatCents: 0, vatRate: 0 };
  const net = Math.round((r.totalCents * 100) / (100 + r.vatRate));
  return { account, netCents: net, vatCents: r.totalCents - net, vatRate: r.vatRate };
}

/** A receipt snapped for a card line already in the bank: the line is filed straight away (cost, VAT, unit). */
export async function receiptForLine(venue: Venue, lineId: string, r: ReadInput, unit: string | null) {
  const [l] = await withTenant(venue.tenantId, (tx) => tx.select().from(t.bankLine).where(and(eq(t.bankLine.id, lineId), eq(t.bankLine.venueId, venue.id), eq(t.bankLine.status, "open"))));
  if (!l) throw new BooksError("That line is already reconciled");
  await assertUnlocked(venue, l.date);
  const b = receiptToBill({ ...r, totalCents: Math.abs(l.amountCents) });
  await withTenant(venue.tenantId, (tx) =>
    tx.update(t.bankLine).set({ status: "reconciled", how: { kind: "categorise", account: b.account, vatRate: b.vatRate, unit: cleanUnit(venue, unit), receipt: { supplier: r.supplier, date: r.date } }, matchRef: `account:${b.account}` }).where(eq(t.bankLine.id, l.id)),
  );
  return b;
}

/** A receipt snapped by a team member: a bill that matches the card line later (company card) or a claim (own money). */
export async function staffReceipt(staff: Staff, venue: Venue, r: ReadInput, unit: string | null, ownMoney: boolean) {
  const b = receiptToBill(r);
  const date = r.date ?? localDate(new Date(), venue.timezone);
  await assertUnlocked(venue, date);
  await withTenant(venue.tenantId, async (tx) => {
    const [row] = await tx.insert(t.booksBill).values({ tenantId: venue.tenantId, venueId: venue.id, date, supplier: r.supplier, account: b.account, netCents: b.netCents, vatRate: String(b.vatRate), vatCents: b.vatCents, claimStaffId: ownMoney ? staff.id : null, unit: cleanUnit(venue, unit), staffId: staff.id, note: "Receipt photo" }).returning();
    await tx.insert(t.auditLog).values({ tenantId: venue.tenantId, actor: `staff:${staff.id}`, action: ownMoney ? "books_claim" : "books_receipt", entity: `bill:${row.id}`, detail: { supplier: r.supplier, total: r.totalCents } });
  });
  return b;
}

/** Costs by business unit for a period: bills (digital receipts, photos, typed) and bank lines filed with a unit. */
export async function costsByUnit(venue: Venue, from: string, to: string) {
  return withTenant(venue.tenantId, async (tx) => {
    const bills = await tx.select().from(t.booksBill).where(and(eq(t.booksBill.venueId, venue.id), gte(t.booksBill.date, from), lte(t.booksBill.date, to), isNotNull(t.booksBill.unit)));
    const lines = await tx.select().from(t.bankLine).where(and(eq(t.bankLine.venueId, venue.id), eq(t.bankLine.status, "reconciled"), gte(t.bankLine.date, from), lte(t.bankLine.date, to)));
    const out = new Map<string, number>();
    for (const b of bills) if (b.account !== "1400") out.set(b.unit!, (out.get(b.unit!) ?? 0) + b.netCents);
    for (const l of lines) {
      const h = l.how as { kind?: string; unit?: string | null; vatRate?: number; account?: string } | null;
      if (h?.kind === "categorise" && h.unit && l.amountCents < 0) {
        const net = NO_VAT_BACK.includes(h.account as Account) ? -l.amountCents : Math.round((-l.amountCents * 100) / (100 + (h.vatRate ?? 0)));
        out.set(h.unit, (out.get(h.unit) ?? 0) + net);
      }
    }
    return unitsOf(venue).map((u) => ({ unit: u, cents: out.get(u) ?? 0 })).concat([...out.keys()].filter((u) => !unitsOf(venue).includes(u)).map((u) => ({ unit: u, cents: out.get(u)! })));
  });
}

/** Digital receipts received, newest first (for the Bills tab). */
export async function digitalReceipts(venue: Venue) {
  return withTenant(venue.tenantId, (tx) => tx.select().from(t.booksBill).where(and(eq(t.booksBill.venueId, venue.id), isNotNull(t.booksBill.sourceOrderId))).limit(50));
}


