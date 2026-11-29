import { BANKS, BILL_CATEGORIES, BooksError, CHART, bankLineJournal, billJournals, completeInvoiceJournal, creditNoteJournal, depreciationJournals, invoiceJournal, invoicePaidOnlineJournal, localDate, manualJournal, payrollPeriod, payrollRunJournal, saleJournal, stockJournal, vat3, vatOnNet, vatPeriod, wagesJournal, type Account, type BankKind, type Journal } from "@round/core";
import { and, asc, eq, gte, inArray, isNotNull, lt, lte, ne, or } from "drizzle-orm";
import { withTenant } from "./index";
import { assertUnlocked } from "./ledger";
import { payrollData } from "./rota";
import * as t from "./schema";
import type { Staff, Venue } from "./services";

/**
 * Complete Books for one venue: every journal is built from what the app already holds, on demand.
 * There's no posting step, no sync and no mapping to go wrong; the only thing typed in is a bill
 * that never passed through the app.
 */
// Months on or before the lock date can't change, so their journals are worked out once and kept (per process).
const lockedCache = new Map<string, { at: number; js: Journal[] }>();

export async function venueJournals(venue: Venue, fromDate: string, toDate: string): Promise<Journal[]> {
  const [v] = await withTenant(venue.tenantId, (tx) => tx.select({ lock: t.venue.booksLockedTo }).from(t.venue).where(eq(t.venue.id, venue.id)));
  const lock = v?.lock ?? null;
  if (!lock || fromDate > lock) return buildJournals(venue, fromDate, toDate);
  const lockedTo = toDate < lock ? toDate : lock;
  const key = `${venue.id}:${fromDate}:${lockedTo}:${lock}`;
  let hit = lockedCache.get(key);
  if (!hit) {
    hit = { at: Date.now(), js: await buildJournals(venue, fromDate, lockedTo) };
    lockedCache.set(key, hit);
    if (lockedCache.size > 500) lockedCache.delete(lockedCache.keys().next().value!);
  }
  if (toDate <= lock) return hit.js;
  const next = new Date(Date.parse(`${lock}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
  return [...hit.js, ...(await buildJournals(venue, next, toDate))];
}

async function buildJournals(venue: Venue, fromDate: string, toDate: string): Promise<Journal[]> {
  const from = new Date(`${fromDate}T00:00:00Z`), to = new Date(new Date(`${toDate}T00:00:00Z`).getTime() + 86_400_000);
  const lo = new Date(from.getTime() - 86_400_000), hi = new Date(to.getTime() + 86_400_000);
  const day = (d: Date) => localDate(d, venue.timezone);
  const inRange = (d: string) => d >= fromDate && d <= toDate;
  const js: Journal[] = [];
  let usesPayroll = false;
  await withTenant(venue.tenantId, async (tx) => {
    // Sales and refunds (local trading day).
    const os = await tx
      .select()
      .from(t.orders)
      .where(and(eq(t.orders.venueId, venue.id), inArray(t.orders.status, ["paid", "refunded"]), or(and(gte(t.orders.paidAt, lo), lt(t.orders.paidAt, hi)), and(isNotNull(t.orders.refundedAt), gte(t.orders.refundedAt, lo), lt(t.orders.refundedAt, hi)))));
    const lines = os.length ? await tx.select().from(t.orderLine).where(inArray(t.orderLine.orderId, os.map((o) => o.id))) : [];
    for (const o of os) {
      if (o.invoiceId) {
        // An invoice paid online settles what the customer owes; the sale was booked on the invoice.
        if (o.paidAt && inRange(day(o.paidAt))) js.push(invoicePaidOnlineJournal(o.id, day(o.paidAt), `#${o.number}`, o.amountPaidCents));
        continue;
      }
      const bo = { id: o.id, number: o.number, provider: o.provider, creditUsedCents: o.creditUsedCents, walletCents: o.walletPaidCents + o.walletBonusCents, amountPaidCents: o.amountPaidCents, tipCents: o.tipCents, lines: lines.filter((l) => l.orderId === o.id).map((l) => ({ grossCents: l.grossCents, vatCents: l.vatCents, vatRate: l.vatRate })) };
      if (o.paidAt && inRange(day(o.paidAt))) js.push(saleJournal(bo, day(o.paidAt)));
      if (o.refundedAt && inRange(day(o.refundedAt))) js.push(saleJournal(bo, day(o.refundedAt), -1));
    }
    // Stock: deliveries as one purchase each; everything else per movement at cost.
    const deliveries = await tx.select().from(t.delivery).where(and(eq(t.delivery.venueId, venue.id), gte(t.delivery.receivedAt, lo), lt(t.delivery.receivedAt, hi)));
    for (const d of deliveries) if (inRange(day(d.receivedAt))) js.push(stockJournal({ id: d.id, kind: "delivery", costCents: d.totalCents, vatCents: d.vatCents }, day(d.receivedAt))!);
    const moves = await tx.select().from(t.stockMovement).where(and(eq(t.stockMovement.venueId, venue.id), ne(t.stockMovement.kind, "delivery"), gte(t.stockMovement.createdAt, lo), lt(t.stockMovement.createdAt, hi)));
    for (const m of moves) {
      if (!inRange(day(m.createdAt))) continue;
      const j = stockJournal({ id: m.id, kind: m.kind, costCents: m.costCents }, day(m.createdAt));
      if (j) js.push(j);
    }
    // Bills typed in, and their payments.
    const bills = await tx.select().from(t.booksBill).where(and(eq(t.booksBill.venueId, venue.id), or(and(gte(t.booksBill.date, fromDate), lte(t.booksBill.date, toDate)), and(isNotNull(t.booksBill.paidAt), gte(t.booksBill.paidAt, fromDate)))));
    for (const b of bills) for (const j of billJournals({ id: b.id, supplier: b.supplier, account: b.account as Account, netCents: b.netCents, vatCents: b.vatCents, paidAt: b.paidAt, paidFrom: b.paidLineId ? null : undefined, staffClaim: !!b.claimStaffId }, b.date)) if (inRange(j.date)) js.push(j);
    // Equipment written off month by month.
    for (const a of await tx.select().from(t.booksBill).where(and(eq(t.booksBill.venueId, venue.id), eq(t.booksBill.account, "1400"), isNotNull(t.booksBill.lifeMonths), lte(t.booksBill.date, toDate))))
      js.push(...depreciationJournals(a.id, a.supplier, a.netCents, a.date, a.lifeMonths!, fromDate, toDate));
    // Complete's own invoices.
    const invs = await tx.select().from(t.billingInvoice).where(and(eq(t.billingInvoice.venueId, venue.id), gte(t.billingInvoice.createdAt, lo), lt(t.billingInvoice.createdAt, hi)));
    for (const i of invs) {
      const s = i.statement as { feesExVatCents?: number; vatCents?: number };
      if (inRange(day(i.createdAt)) && (s.feesExVatCents || s.vatCents)) js.push(completeInvoiceJournal(i.id, day(i.createdAt), s.feesExVatCents ?? 0, s.vatCents ?? 0));
    }
    // Bank lines as reconciled (payouts, bills, invoices, wages, Revenue, transfers, categorised spend).
    const accts = await tx.select().from(t.bankAccount).where(eq(t.bankAccount.venueId, venue.id));
    const bank = await tx.select().from(t.bankLine).where(and(eq(t.bankLine.venueId, venue.id), eq(t.bankLine.status, "reconciled"), gte(t.bankLine.date, fromDate), lte(t.bankLine.date, toDate)));
    for (const l of bank) {
      const acct = accts.find((a) => a.id === l.bankAccountId);
      if (acct && l.how) js.push(bankLineJournal(BANKS[acct.kind as BankKind].account, { id: l.id, date: l.date, amountCents: l.amountCents, description: l.description }, l.how as Parameters<typeof bankLineJournal>[2]));
    }
    // Sales invoices, journals and opening balances, pay runs.
    for (const i of await tx.select().from(t.booksInvoice).where(and(eq(t.booksInvoice.venueId, venue.id), ne(t.booksInvoice.status, "void"), ne(t.booksInvoice.kind, "quote"), gte(t.booksInvoice.date, fromDate), lte(t.booksInvoice.date, toDate))))
      js.push(i.kind === "credit" ? creditNoteJournal(i.id, i.number, i.date, i.customer, i.lines) : invoiceJournal(i.id, i.number, i.date, i.customer, i.lines));
    for (const j of await tx.select().from(t.booksJournal).where(and(eq(t.booksJournal.venueId, venue.id), gte(t.booksJournal.date, fromDate), lte(t.booksJournal.date, toDate))))
      js.push(manualJournal(j.id, j.date, j.memo, j.lines as { account: Account; amount: number }[], { opening: j.opening }));
    const runs = await tx.select().from(t.payrollRun).where(eq(t.payrollRun.venueId, venue.id));
    usesPayroll = runs.length > 0;
    for (const r of runs) if (r.status === "final" && inRange(r.periodEnd)) js.push(payrollRunJournal({ ...r }));
  });
  // Wages from clock-ins, and tips shared out with them, dated the period's last day: an estimate
  // used only until the venue enters pay runs from its payroll software.
  if (usesPayroll) return js.sort((a, b) => a.date.localeCompare(b.date));
  const pay = await payrollData(venue, from, to);
  const rows = payrollPeriod(pay.shifts, { until: to, tz: venue.timezone, sundayPremiumPct: venue.sundayPremiumPct, tipsCents: pay.tipsCents });
  const w = wagesJournal(`wages:${fromDate}:${toDate}`, toDate, rows.reduce((s, r) => s + r.grossCents, 0), pay.tipsCents);
  if (w) js.push(w);
  return js.sort((a, b) => a.date.localeCompare(b.date));
}

export interface BillInput { date: string; supplier: string; account: string; net: number; vatRate: number; paid: boolean; note?: string; lifeMonths?: number | null; claimStaffId?: string | null; receipt?: string | null; dueDate?: string | null }

/** A bill from outside the app. Managers type the net and pick the VAT rate; the VAT is worked out. */
export async function addBill(staff: Staff, venue: Venue, b: BillInput) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(b.date)) throw new BooksError("Pick the bill's date");
  const supplier = String(b.supplier ?? "").trim().slice(0, 80);
  if (supplier.length < 2) throw new BooksError("Who is the bill from?");
  if (!BILL_CATEGORIES.includes(b.account as Account)) throw new BooksError("Pick what the bill is for");
  const net = Math.round(Number(b.net));
  if (!(net > 0 && net < 10_000_000)) throw new BooksError("Enter the amount before VAT");
  const rate = Number(b.vatRate);
  if (![0, 9, 13.5, 23].includes(rate)) throw new BooksError("Pick a VAT rate");
  await assertOpen(venue, b.date);
  await assertUnlocked(venue, b.date);
  return withTenant(venue.tenantId, async (tx) => {
    const [row] = await tx.insert(t.booksBill).values({ tenantId: venue.tenantId, venueId: venue.id, date: b.date, supplier, account: b.account, netCents: net, vatRate: String(rate), vatCents: vatOnNet(net, rate), paidAt: b.paid ? b.date : null, note: String(b.note ?? "").slice(0, 200), staffId: staff.id, lifeMonths: b.account === "1400" ? Math.max(1, Math.min(600, Math.round(b.lifeMonths || 60))) : null, claimStaffId: b.claimStaffId || null, receipt: b.receipt ?? null, dueDate: b.dueDate ?? null }).returning();
    await tx.insert(t.auditLog).values({ tenantId: venue.tenantId, actor: `staff:${staff.id}`, action: b.claimStaffId ? "books_claim" : "books_bill", entity: `bill:${row.id}`, detail: { supplier, net } });
    return row;
  });
}

export async function markBillPaid(venue: Venue, id: string, date: string) {
  await withTenant(venue.tenantId, (tx) => tx.update(t.booksBill).set({ paidAt: date }).where(and(eq(t.booksBill.id, id), eq(t.booksBill.venueId, venue.id))));
}

export async function deleteBill(venue: Venue, id: string) {
  const [b] = await withTenant(venue.tenantId, (tx) => tx.select().from(t.booksBill).where(and(eq(t.booksBill.id, id), eq(t.booksBill.venueId, venue.id))));
  if (!b) return;
  await assertOpen(venue, b.date);
  await withTenant(venue.tenantId, (tx) => tx.delete(t.booksBill).where(eq(t.booksBill.id, id)));
}

export async function recentBills(venue: Venue) {
  return withTenant(venue.tenantId, (tx) => tx.select().from(t.booksBill).where(eq(t.booksBill.venueId, venue.id)).orderBy(asc(t.booksBill.paidAt), asc(t.booksBill.date)).limit(100));
}

async function filedPeriod(venue: Venue, key: string) {
  const [p] = await withTenant(venue.tenantId, (tx) => tx.select().from(t.booksPeriod).where(and(eq(t.booksPeriod.venueId, venue.id), eq(t.booksPeriod.periodKey, key))));
  return p ?? null;
}

/** Bills can't be added or removed in a VAT period that's been filed. */
async function assertOpen(venue: Venue, date: string) {
  if (await filedPeriod(venue, vatPeriod(date).key)) throw new BooksError(`The VAT return for ${vatPeriod(date).label} is filed: put this bill in the current period`);
}

/** A VAT period's VAT3 figures, and what was filed (if it was). */
export async function vatReturn(venue: Venue, date: string) {
  const p = vatPeriod(date);
  const figures = vat3(await venueJournals(venue, p.from, p.to));
  const filed = await filedPeriod(venue, p.key);
  return { period: p, figures, filed: filed ? { at: filed.filedAt, figures: filed.filed } : null, changedSinceFiled: !!filed && JSON.stringify(filed.filed) !== JSON.stringify(figures) };
}

/** Marks a VAT period as filed on ROS, keeping the figures as filed. */
export async function fileVatReturn(staff: Staff, venue: Venue, date: string) {
  const r = await vatReturn(venue, date);
  if (r.filed) throw new BooksError("Already marked as filed");
  await withTenant(venue.tenantId, (tx) => tx.insert(t.booksPeriod).values({ tenantId: venue.tenantId, venueId: venue.id, periodKey: r.period.key, filed: r.figures, staffId: staff.id }));
  return r.figures;
}

export const accountName = (a: string) => (CHART as Record<string, { name: string }>)[a]?.name ?? a;
