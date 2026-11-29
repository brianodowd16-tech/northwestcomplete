import { type PaymentProvider, BANKS, BooksError, CHART, PAYROLL_DIRECTORY, checkPayrollRun, invoiceTotals, localDate, manualJournal, ruleFor, suggestMatch, type Account, type BankKind, type Candidate, type StatementLine } from "@round/core";
import { and, asc, desc, eq, gte, isNotNull, isNull, lt, lte, ne } from "drizzle-orm";
import { randomBytes } from "node:crypto";
import { dayCardTakings } from "./connect";
import { systemDb, withTenant } from "./index";
import { queueEmail } from "./platform";
import * as t from "./schema";
import { startCheckout, type Customer, type Staff, type Venue } from "./services";

/**
 * Complete Books, part two: banks and reconciliation, sales invoices, journals, pay runs and the lock
 * date. Choices are saved here; the journals they produce are built in books.ts like everything else.
 */

type Line = typeof t.bankLine.$inferSelect;

export async function assertUnlocked(venue: Venue, date: string) {
  const [v] = await withTenant(venue.tenantId, (tx) => tx.select({ l: t.venue.booksLockedTo }).from(t.venue).where(eq(t.venue.id, venue.id)));
  if (v?.l && date <= v.l) throw new BooksError(`The books are locked up to ${v.l}: ask your accountant to unlock them`);
}

export async function setLockDate(venue: Venue, date: string | null) {
  if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new BooksError("Pick a date");
  await withTenant(venue.tenantId, (tx) => tx.update(t.venue).set({ booksLockedTo: date }).where(eq(t.venue.id, venue.id)));
}

// ---------------------------------------------------------------- bank accounts and lines

export async function bankAccounts(venue: Venue) {
  return withTenant(venue.tenantId, (tx) => tx.select().from(t.bankAccount).where(eq(t.bankAccount.venueId, venue.id)).orderBy(asc(t.bankAccount.createdAt)));
}

export async function addBankAccount(venue: Venue, kind: BankKind) {
  if (!(kind in BANKS)) throw new BooksError("Pick a bank");
  await withTenant(venue.tenantId, (tx) => tx.insert(t.bankAccount).values({ tenantId: venue.tenantId, venueId: venue.id, kind, name: BANKS[kind].name }).onConflictDoNothing());
  return (await bankAccounts(venue)).find((b) => b.kind === kind)!;
}

/** Adds statement lines (the same line twice is ignored), then reconciles what it confidently can. */
export async function importLines(venue: Venue, kind: BankKind, lines: StatementLine[]) {
  const acct = await addBankAccount(venue, kind);
  const added = await withTenant(venue.tenantId, async (tx) => {
    if (!lines.length) return 0;
    const r = await tx
      .insert(t.bankLine)
      .values(lines.map((l) => ({ tenantId: venue.tenantId, venueId: venue.id, bankAccountId: acct.id, externalId: l.externalId.slice(0, 120), date: l.date, amountCents: l.amountCents, description: l.description })))
      .onConflictDoNothing()
      .returning({ id: t.bankLine.id });
    await tx.update(t.bankAccount).set({ lastImportAt: new Date() }).where(eq(t.bankAccount.id, acct.id));
    return r.length;
  });
  const matched = await autoReconcile(venue);
  return { added, matched };
}

/** Everything a bank line might settle, for matching. */
export async function candidates(venue: Venue): Promise<Candidate[]> {
  const today = localDate(new Date(), venue.timezone);
  const out: Candidate[] = [];
  const used = new Set(
    (await withTenant(venue.tenantId, (tx) => tx.select({ r: t.bankLine.matchRef }).from(t.bankLine).where(and(eq(t.bankLine.venueId, venue.id), ne(t.bankLine.status, "open"))))).map((x) => x.r),
  );
  for (let n = 1; n <= 14; n++) {
    const d = localDate(new Date(Date.now() - n * 86_400_000), venue.timezone);
    const c = await dayCardTakings(venue, d);
    if (c.myposCents > 0 && !used.has(`payout:mypos:${d}`)) out.push({ kind: "payout", ref: `payout:mypos:${d}`, amountCents: c.myposCents, date: d, label: `myPOS card takings ${d}` });
    if (c.revolutCents > 0 && !used.has(`payout:revolut:${d}`)) out.push({ kind: "payout", ref: `payout:revolut:${d}`, amountCents: c.revolutCents, date: d, label: `Revolut card takings ${d}` });
  }
  await withTenant(venue.tenantId, async (tx) => {
    const unpaid = await tx.select().from(t.booksBill).where(and(eq(t.booksBill.venueId, venue.id), isNull(t.booksBill.paidAt), isNull(t.booksBill.claimStaffId)));
    for (const b of unpaid.filter((x) => !x.sourceOrderId)) out.push({ kind: "bill", ref: `bill:${b.id}`, amountCents: -(b.netCents + b.vatCents), date: b.date, label: `Bill: ${b.supplier}` });
    // A digital receipt may be several bills (meal, room, other): the card line pays them together.
    const purchases = new Map<string, typeof unpaid>();
    for (const b of unpaid.filter((x) => x.sourceOrderId)) purchases.set(b.sourceOrderId!, [...(purchases.get(b.sourceOrderId!) ?? []), b]);
    for (const [oid, bs] of purchases) out.push({ kind: "bill", ref: `purchase:${oid}`, amountCents: -bs.reduce((s2, b) => s2 + b.netCents + b.vatCents, 0), date: bs[0].date, label: `Card purchase: ${bs[0].supplier}` });
    for (const i of await tx.select().from(t.booksInvoice).where(and(eq(t.booksInvoice.venueId, venue.id), eq(t.booksInvoice.status, "sent"), eq(t.booksInvoice.kind, "invoice"))))
      out.push({ kind: "invoice", ref: `invoice:${i.id}`, amountCents: i.totalCents, date: i.date, label: `Invoice ${i.number}: ${i.customer}` });
    for (const r of await tx.select().from(t.payrollRun).where(and(eq(t.payrollRun.venueId, venue.id), eq(t.payrollRun.status, "final")))) {
      if (!used.has(`wages:${r.id}`)) out.push({ kind: "wages", ref: `wages:${r.id}`, amountCents: -r.netCents, date: r.payDate, label: `Net wages to ${r.periodEnd}` });
      const rev = r.payeCents + r.uscCents + r.employeePrsiCents + r.employerPrsiCents;
      if (rev && !used.has(`revenue:${r.id}`)) out.push({ kind: "revenue", ref: `revenue:${r.id}`, amountCents: -rev, date: r.payDate, label: `Revenue (PAYE/USC/PRSI) to ${r.periodEnd}` });
    }
    // Money moved between the venue's own accounts: an open line elsewhere with the opposite amount.
    const accts = await tx.select().from(t.bankAccount).where(eq(t.bankAccount.venueId, venue.id));
    for (const l of await tx.select().from(t.bankLine).where(and(eq(t.bankLine.venueId, venue.id), eq(t.bankLine.status, "open"))))
      out.push({ kind: "transfer", ref: `transfer:${l.id}`, amountCents: -l.amountCents, date: l.date, label: `Transfer with ${accts.find((a) => a.id === l.bankAccountId)?.name ?? "another account"}` });
  });
  return out.filter((c) => c.date <= today || c.kind !== "payout");
}

/** Reconciles open lines by the venue's rules and confident matches. Anything unsure waits for a tap. */
export async function autoReconcile(venue: Venue) {
  const rules = await withTenant(venue.tenantId, (tx) => tx.select().from(t.bankRule).where(eq(t.bankRule.venueId, venue.id)));
  const open = await withTenant(venue.tenantId, (tx) => tx.select().from(t.bankLine).where(and(eq(t.bankLine.venueId, venue.id), eq(t.bankLine.status, "open"))).orderBy(asc(t.bankLine.date)));
  let n = 0;
  for (const l of open) {
    const cands = (await candidates(venue)).filter((c) => !(c.kind === "transfer" && c.ref === `transfer:${l.id}`));
    const m = suggestMatch({ externalId: l.externalId, date: l.date, amountCents: l.amountCents, description: l.description }, cands);
    if (m) {
      await applyMatch(venue, l, m.ref).catch(() => {});
      n++;
      continue;
    }
    const rule = ruleFor(l.description, rules.map((r) => ({ contains: r.contains, account: r.account as Account, vatRate: Number(r.vatRate) })));
    if (rule) {
      await categorise(venue, l.id, rule.account, rule.vatRate, false).catch(() => {});
      n++;
    }
  }
  return n;
}

async function lineFor(venue: Venue, id: string) {
  const [l] = await withTenant(venue.tenantId, (tx) => tx.select().from(t.bankLine).where(and(eq(t.bankLine.id, id), eq(t.bankLine.venueId, venue.id))));
  if (!l) throw new BooksError("Line not found");
  if (l.status !== "open") throw new BooksError("Already reconciled");
  await assertUnlocked(venue, l.date);
  return l;
}

/** Settles a line against a candidate (payout, bill, invoice, wages, Revenue or a transfer). */
export async function applyMatch(venue: Venue, line: Line | string, ref: string) {
  const l = typeof line === "string" ? await lineFor(venue, line) : line;
  const [kind, a, b] = ref.split(":");
  await withTenant(venue.tenantId, async (tx) => {
    let how: Record<string, unknown>;
    if (kind === "payout") {
      const exp = await dayCardTakings(venue, b);
      how = { kind: "payout", clearing: "1000", expectedCents: a === "mypos" ? exp.myposCents : exp.revolutCents };
    } else if (kind === "bill") {
      how = { kind: "settle", account: "2200" };
      await tx.update(t.booksBill).set({ paidAt: l.date, paidLineId: l.id }).where(and(eq(t.booksBill.id, a), eq(t.booksBill.venueId, venue.id)));
    } else if (kind === "purchase") {
      how = { kind: "settle", account: "2200" };
      await tx.update(t.booksBill).set({ paidAt: l.date, paidLineId: l.id }).where(and(eq(t.booksBill.sourceOrderId, a), eq(t.booksBill.venueId, venue.id)));
    } else if (kind === "invoice") {
      how = { kind: "settle", account: "1130" };
      await tx.update(t.booksInvoice).set({ status: "paid", paidAt: l.date }).where(and(eq(t.booksInvoice.id, a), eq(t.booksInvoice.venueId, venue.id)));
    } else if (kind === "wages") how = { kind: "settle", account: "2300" };
    else if (kind === "revenue") how = { kind: "settle", account: "2310" };
    else if (kind === "transfer") {
      const [other] = await tx.select().from(t.bankLine).where(and(eq(t.bankLine.id, a), eq(t.bankLine.venueId, venue.id), eq(t.bankLine.status, "open")));
      if (!other) throw new BooksError("That transfer is already reconciled");
      const [acct] = await tx.select().from(t.bankAccount).where(eq(t.bankAccount.id, other.bankAccountId));
      how = { kind: "transfer", to: BANKS[acct.kind as BankKind].account };
      await tx.update(t.bankLine).set({ status: "pair", matchRef: `transfer:${l.id}` }).where(eq(t.bankLine.id, other.id));
    } else throw new BooksError("Unknown match");
    await tx.update(t.bankLine).set({ status: "reconciled", how, matchRef: ref }).where(eq(t.bankLine.id, l.id));
  });
}

/** Files a line under an account (VAT taken out of the amount), and optionally remembers it as a rule. */
export async function categorise(venue: Venue, lineId: string, account: string, vatRate: number, remember: boolean) {
  const l = await lineFor(venue, lineId);
  if (!(account in CHART) || account.startsWith("102")) throw new BooksError("Pick what it was for");
  if (![0, 9, 13.5, 23].includes(vatRate)) throw new BooksError("Pick a VAT rate");
  await withTenant(venue.tenantId, async (tx) => {
    await tx.update(t.bankLine).set({ status: "reconciled", how: { kind: "categorise", account, vatRate }, matchRef: `account:${account}` }).where(eq(t.bankLine.id, l.id));
    const words = l.description.replace(/[0-9/.,:#*-]+/g, " ").trim().split(/\s+/).slice(0, 2).join(" ");
    if (remember && words.length >= 3) await tx.insert(t.bankRule).values({ tenantId: venue.tenantId, venueId: venue.id, contains: words.slice(0, 40), account, vatRate: String(vatRate) });
  });
}

/** Undo: the line goes back to open, and what it settled goes back to unpaid. */
export async function unreconcile(venue: Venue, lineId: string) {
  const [l] = await withTenant(venue.tenantId, (tx) => tx.select().from(t.bankLine).where(and(eq(t.bankLine.id, lineId), eq(t.bankLine.venueId, venue.id))));
  if (!l || l.status !== "reconciled") return;
  await assertUnlocked(venue, l.date);
  const [kind, a] = String(l.matchRef ?? "").split(":");
  await withTenant(venue.tenantId, async (tx) => {
    if (kind === "bill") await tx.update(t.booksBill).set({ paidAt: null, paidLineId: null }).where(eq(t.booksBill.id, a));
    if (kind === "purchase") await tx.update(t.booksBill).set({ paidAt: null, paidLineId: null }).where(eq(t.booksBill.sourceOrderId, a));
    if (kind === "invoice") await tx.update(t.booksInvoice).set({ status: "sent", paidAt: null }).where(eq(t.booksInvoice.id, a));
    if (kind === "transfer") await tx.update(t.bankLine).set({ status: "open", matchRef: null }).where(eq(t.bankLine.id, a));
    await tx.update(t.bankLine).set({ status: "open", how: null, matchRef: null }).where(eq(t.bankLine.id, l.id));
  });
}

/** Lines to reconcile, each with its best suggestion, and recent reconciled ones. */
export async function bankReview(venue: Venue) {
  const accts = await bankAccounts(venue);
  const lines = await withTenant(venue.tenantId, (tx) => tx.select().from(t.bankLine).where(eq(t.bankLine.venueId, venue.id)).orderBy(desc(t.bankLine.date)).limit(300));
  const cands = await candidates(venue);
  const open = lines.filter((l) => l.status === "open").map((l) => ({ ...l, account: accts.find((a) => a.id === l.bankAccountId)!, suggestion: suggestMatch({ externalId: l.externalId, date: l.date, amountCents: l.amountCents, description: l.description }, cands.filter((c) => c.ref !== `transfer:${l.id}`)) }));
  const balances = accts.map((a) => ({ ...a, statementCents: lines.filter((l) => l.bankAccountId === a.id).reduce((s, l) => s + l.amountCents, 0), open: lines.filter((l) => l.bankAccountId === a.id && l.status === "open").length }));
  return { accounts: balances, open, done: lines.filter((l) => l.status !== "open").slice(0, 30).map((l) => ({ ...l, account: accts.find((a) => a.id === l.bankAccountId)! })) };
}

// ---------------------------------------------------------------- sales invoices

export async function createInvoice(staff: Staff, venue: Venue, input: { customer: string; email?: string; date: string; dueDays?: number; lines: { description: string; netCents: number; vatRate: number }[]; kind?: "invoice" | "quote" | "credit"; repeatMonths?: number | null; appUrl?: string }) {
  const kind = input.kind ?? "invoice";
  const prefix = { invoice: "INV", quote: "QU", credit: "CN" }[kind];
  const repeat = kind === "invoice" && input.repeatMonths && input.repeatMonths > 0 ? Math.min(12, Math.round(input.repeatMonths)) : null;
  const customer = String(input.customer ?? "").trim().slice(0, 100);
  if (customer.length < 2) throw new BooksError("Who is the invoice to?");
  const lines = input.lines.map((l) => ({ description: String(l.description ?? "").trim().slice(0, 120), netCents: Math.round(l.netCents), vatRate: Number(l.vatRate) })).filter((l) => l.description && l.netCents > 0);
  if (!lines.length) throw new BooksError("Add at least one line");
  if (lines.some((l) => ![0, 9, 13.5, 23].includes(l.vatRate))) throw new BooksError("Pick a VAT rate for each line");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date)) throw new BooksError("Pick the invoice date");
  await assertUnlocked(venue, input.date);
  const tot = invoiceTotals(lines);
  const due = new Date(Date.parse(`${input.date}T00:00:00Z`) + (input.dueDays ?? 14) * 86_400_000).toISOString().slice(0, 10);
  const inv = await withTenant(venue.tenantId, async (tx) => {
    const n = (await tx.select({ id: t.booksInvoice.id }).from(t.booksInvoice).where(and(eq(t.booksInvoice.venueId, venue.id), eq(t.booksInvoice.kind, kind)))).length + 1;
    const next = repeat ? addMonths(input.date, repeat) : null;
    const [row] = await tx
      .insert(t.booksInvoice)
      .values({ tenantId: venue.tenantId, venueId: venue.id, number: `${prefix}-${String(n).padStart(4, "0")}`, kind, customer, email: String(input.email ?? "").trim().slice(0, 200), date: input.date, dueDate: due, lines, totalCents: tot.totalCents, repeatMonths: repeat, nextDate: next, payToken: kind === "invoice" ? randomBytes(18).toString("base64url") : null })
      .returning();
    await tx.insert(t.auditLog).values({ tenantId: venue.tenantId, actor: `staff:${staff.id}`, action: `books_${kind}`, entity: `invoice:${row.id}`, detail: { number: row.number, total: row.totalCents } });
    return row;
  });
  if (inv.email) {
    const e = (c: number) => `€${(c / 100).toFixed(2)}`;
    const word = { invoice: "Invoice", quote: "Quote", credit: "Credit note" }[kind];
    const pay = kind === "invoice" ? `\n\nPay online: ${input.appUrl ?? ""}/pay/${inv.payToken}\nOr by bank transfer quoting ${inv.number}.` : kind === "quote" ? "\n\nReply to accept, and we'll confirm the booking." : "";
    const text = `${word} ${inv.number} from ${venue.name}${venue.vatNumber ? ` (VAT ${venue.vatNumber})` : ""}\nTo: ${customer}\nDate: ${inv.date}${kind === "invoice" ? ` · Due: ${due}` : ""}\n\n${lines.map((l) => `${l.description}: ${e(l.netCents)} + VAT ${l.vatRate}%`).join("\n")}\n\nNet ${e(tot.netCents)} · VAT ${e(tot.vatCents)} · Total ${e(tot.totalCents)}${pay}\n\nThank you!`;
    await queueEmail({ to: inv.email, subject: `${word} ${inv.number} from ${venue.name}: ${e(tot.totalCents)}`, text, dedupeKey: `books-invoice:${inv.id}` });
  }
  await autoReconcile(venue);
  return inv;
}

export async function invoices(venue: Venue) {
  return withTenant(venue.tenantId, (tx) => tx.select().from(t.booksInvoice).where(eq(t.booksInvoice.venueId, venue.id)).orderBy(desc(t.booksInvoice.date)).limit(100));
}

export async function voidInvoice(venue: Venue, id: string) {
  const [i] = await withTenant(venue.tenantId, (tx) => tx.select().from(t.booksInvoice).where(and(eq(t.booksInvoice.id, id), eq(t.booksInvoice.venueId, venue.id))));
  if (!i || i.status !== "sent") throw new BooksError("Only unpaid invoices can be voided");
  await assertUnlocked(venue, i.date);
  await withTenant(venue.tenantId, (tx) => tx.update(t.booksInvoice).set({ status: "void" }).where(eq(t.booksInvoice.id, id)));
}

// ---------------------------------------------------------------- journals and pay runs

export async function addJournal(staff: Staff, venue: Venue, input: { date: string; memo: string; lines: { account: string; amount: number }[]; opening?: boolean }) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date)) throw new BooksError("Pick the date");
  await assertUnlocked(venue, input.date);
  manualJournal("check", input.date, input.memo, input.lines as { account: Account; amount: number }[], { opening: input.opening }); // throws unless it balances
  await withTenant(venue.tenantId, (tx) => tx.insert(t.booksJournal).values({ tenantId: venue.tenantId, venueId: venue.id, date: input.date, memo: String(input.memo ?? "").slice(0, 200), lines: input.lines.filter((l) => l.amount), opening: !!input.opening, staffId: staff.id }));
}

export async function journals(venue: Venue) {
  return withTenant(venue.tenantId, (tx) => tx.select().from(t.booksJournal).where(eq(t.booksJournal.venueId, venue.id)).orderBy(desc(t.booksJournal.date)).limit(100));
}

export async function deleteJournal(venue: Venue, id: string) {
  const [j] = await withTenant(venue.tenantId, (tx) => tx.select().from(t.booksJournal).where(and(eq(t.booksJournal.id, id), eq(t.booksJournal.venueId, venue.id))));
  if (!j) return;
  await assertUnlocked(venue, j.date);
  await withTenant(venue.tenantId, (tx) => tx.delete(t.booksJournal).where(eq(t.booksJournal.id, id)));
}

export interface PayRunInput { provider: string; periodStart: string; periodEnd: string; payDate: string; grossCents: number; tipsCents: number; employerPrsiCents: number; payeCents: number; uscCents: number; employeePrsiCents: number; otherDeductionsCents: number; netCents: number }

/** The totals of a pay run from the payroll software. They must add up (gross = net + deductions). */
export async function addPayrollRun(staff: Staff, venue: Venue, r: PayRunInput) {
  if (!PAYROLL_DIRECTORY.some((p) => p.id === r.provider)) throw new BooksError("Pick your payroll software");
  for (const d of [r.periodStart, r.periodEnd, r.payDate]) if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) throw new BooksError("Pick the period and pay date");
  if (r.periodEnd < r.periodStart) throw new BooksError("The period ends before it starts");
  const { provider: _p, periodStart: _a, periodEnd: _b, payDate: _c, ...figures } = r;
  checkPayrollRun(figures);
  await assertUnlocked(venue, r.periodEnd);
  await withTenant(venue.tenantId, (tx) => tx.insert(t.payrollRun).values({ tenantId: venue.tenantId, venueId: venue.id, ...r, staffId: staff.id }).onConflictDoUpdate({ target: [t.payrollRun.venueId, t.payrollRun.periodEnd], set: { ...r, staffId: staff.id } }));
  await autoReconcile(venue);
}

export async function payrollRuns(venue: Venue) {
  return withTenant(venue.tenantId, (tx) => tx.select().from(t.payrollRun).where(eq(t.payrollRun.venueId, venue.id)).orderBy(desc(t.payrollRun.periodEnd)).limit(60));
}

/** Who owes the venue (invoices) and whom it owes (bills), for the aged reports. */
export async function openItems(venue: Venue) {
  return withTenant(venue.tenantId, async (tx) => ({
    receivable: (await tx.select().from(t.booksInvoice).where(and(eq(t.booksInvoice.venueId, venue.id), eq(t.booksInvoice.status, "sent")))).map((i) => ({ name: `${i.number} · ${i.customer}`, date: i.dueDate, outstandingCents: i.totalCents })),
    payable: (await tx.select().from(t.booksBill).where(and(eq(t.booksBill.venueId, venue.id), isNull(t.booksBill.paidAt)))).map((b) => ({ name: b.supplier, date: b.dueDate ?? b.date, outstandingCents: b.netCents + b.vatCents })),
  }));
}



const addMonths = (d: string, n: number) => {
  const [y, m, day] = d.split("-").map(Number);
  const last = new Date(Date.UTC(y, m - 1 + n + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 1 + n, Math.min(day, last))).toISOString().slice(0, 10);
};

/** A quote the customer accepted becomes an invoice. */
export async function acceptQuote(staff: Staff, venue: Venue, id: string, appUrl: string) {
  const [q] = await withTenant(venue.tenantId, (tx) => tx.select().from(t.booksInvoice).where(and(eq(t.booksInvoice.id, id), eq(t.booksInvoice.venueId, venue.id), eq(t.booksInvoice.kind, "quote"), eq(t.booksInvoice.status, "sent"))));
  if (!q) throw new BooksError("Quote not found");
  const inv = await createInvoice(staff, venue, { customer: q.customer, email: q.email, date: localDate(new Date(), venue.timezone), lines: q.lines, appUrl });
  await withTenant(venue.tenantId, (tx) => tx.update(t.booksInvoice).set({ status: "accepted" }).where(eq(t.booksInvoice.id, q.id)));
  return inv;
}

/**
 * Daily: repeating invoices go out on their date, and unpaid invoices get a polite reminder one,
 * seven and fourteen days after they're due (once each).
 */
export async function invoiceAutomation(venue: Venue, appUrl: string, today = localDate(new Date(), venue.timezone)) {
  const due = await withTenant(venue.tenantId, (tx) => tx.select().from(t.booksInvoice).where(and(eq(t.booksInvoice.venueId, venue.id), isNotNull(t.booksInvoice.nextDate), lte(t.booksInvoice.nextDate, today), ne(t.booksInvoice.status, "void"))));
  let made = 0, reminded = 0;
  for (const inv of due) {
    const sys = { id: inv.id, tenantId: venue.tenantId, venueId: venue.id } as unknown as Staff;
    await withTenant(venue.tenantId, (tx) => tx.update(t.booksInvoice).set({ nextDate: addMonths(inv.nextDate!, inv.repeatMonths ?? 1) }).where(eq(t.booksInvoice.id, inv.id)));
    const copy = await createInvoice(sys, venue, { customer: inv.customer, email: inv.email, date: inv.nextDate!, lines: inv.lines, appUrl });
    await withTenant(venue.tenantId, (tx) => tx.update(t.booksInvoice).set({ repeatMonths: null, nextDate: null }).where(eq(t.booksInvoice.id, copy.id)));
    made++;
  }
  const open = await withTenant(venue.tenantId, (tx) => tx.select().from(t.booksInvoice).where(and(eq(t.booksInvoice.venueId, venue.id), eq(t.booksInvoice.kind, "invoice"), eq(t.booksInvoice.status, "sent"))));
  for (const inv of open) {
    if (!inv.email) continue;
    const late = Math.floor((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${inv.dueDate}T00:00:00Z`)) / 86_400_000);
    const step = [1, 7, 14].filter((d) => late >= d).length;
    if (step <= inv.remindersSent) continue;
    await queueEmail({ to: inv.email, subject: `Reminder: ${inv.number} from ${venue.name} is due`, text: `Hi ${inv.customer},\n\nJust a reminder that invoice ${inv.number} for €${(inv.totalCents / 100).toFixed(2)} was due on ${inv.dueDate}.\n\nPay online: ${appUrl}/pay/${inv.payToken}\n\nIf you've already paid, thank you and please ignore this.\n\n${venue.name}`, dedupeKey: `books-reminder:${inv.id}:${step}` });
    await withTenant(venue.tenantId, (tx) => tx.update(t.booksInvoice).set({ remindersSent: step }).where(eq(t.booksInvoice.id, inv.id)));
    reminded++;
  }
  return { made, reminded };
}

/** Customers and suppliers, from invoices and bills, with what's open. */
export async function contacts(venue: Venue) {
  return withTenant(venue.tenantId, async (tx) => {
    const invs = await tx.select().from(t.booksInvoice).where(and(eq(t.booksInvoice.venueId, venue.id), ne(t.booksInvoice.status, "void"), ne(t.booksInvoice.kind, "quote")));
    const bills = await tx.select().from(t.booksBill).where(eq(t.booksBill.venueId, venue.id));
    const map = new Map<string, { name: string; email: string; owesYou: number; youOwe: number; invoices: number; bills: number }>();
    const get = (name: string) => map.get(name.toLowerCase()) ?? map.set(name.toLowerCase(), { name, email: "", owesYou: 0, youOwe: 0, invoices: 0, bills: 0 }).get(name.toLowerCase())!;
    for (const i of invs) {
      const c = get(i.customer);
      c.invoices++;
      c.email ||= i.email;
      if (i.status === "sent") c.owesYou += i.kind === "credit" ? -i.totalCents : i.totalCents;
    }
    for (const b of bills) {
      const c = get(b.supplier);
      c.bills++;
      if (!b.paidAt) c.youOwe += b.netCents + b.vatCents;
    }
    return [...map.values()].sort((a, b) => b.owesYou + b.youOwe - (a.owesYou + a.youOwe) || a.name.localeCompare(b.name));
  });
}

/** Emails a customer a statement of their open invoices. */
export async function emailStatement(venue: Venue, customer: string, appUrl: string) {
  const invs = (await withTenant(venue.tenantId, (tx) => tx.select().from(t.booksInvoice).where(and(eq(t.booksInvoice.venueId, venue.id), eq(t.booksInvoice.status, "sent"), ne(t.booksInvoice.kind, "quote"))))).filter((i) => i.customer.toLowerCase() === customer.toLowerCase());
  const to = invs.find((i) => i.email)?.email;
  if (!to) throw new BooksError("No email for this customer");
  const e = (c: number) => `€${(c / 100).toFixed(2)}`;
  const total = invs.reduce((s, i) => s + (i.kind === "credit" ? -i.totalCents : i.totalCents), 0);
  await queueEmail({ to, subject: `Statement from ${venue.name}: ${e(total)} outstanding`, text: `Statement for ${customer}\n\n${invs.map((i) => `${i.number} · ${i.date} · due ${i.dueDate} · ${i.kind === "credit" ? "−" : ""}${e(i.totalCents)}${i.payToken ? ` · pay: ${appUrl}/pay/${i.payToken}` : ""}`).join("\n")}\n\nTotal outstanding: ${e(total)}\n\n${venue.name}`, dedupeKey: `statement:${venue.id}:${customer}:${localDate(new Date(), venue.timezone)}` });
}

export async function setBudget(venue: Venue, account: string, monthlyCents: number) {
  if (!(account in CHART)) throw new BooksError("Unknown account");
  await withTenant(venue.tenantId, (tx) =>
    monthlyCents > 0
      ? tx.insert(t.booksBudget).values({ tenantId: venue.tenantId, venueId: venue.id, account, monthlyCents }).onConflictDoUpdate({ target: [t.booksBudget.venueId, t.booksBudget.account], set: { monthlyCents } })
      : tx.delete(t.booksBudget).where(and(eq(t.booksBudget.venueId, venue.id), eq(t.booksBudget.account, account))),
  );
}

export async function budgets(venue: Venue) {
  return withTenant(venue.tenantId, (tx) => tx.select().from(t.booksBudget).where(eq(t.booksBudget.venueId, venue.id)));
}

/** Sales and cost of sales by department (bar, kitchen, other) from order lines and recipe stock used. */
export async function departments(venue: Venue, from: string, to: string) {
  const lo = new Date(`${from}T00:00:00Z`), hi = new Date(new Date(`${to}T00:00:00Z`).getTime() + 86_400_000);
  return withTenant(venue.tenantId, async (tx) => {
    const lines = await tx
      .select({ station: t.orderLine.station, gross: t.orderLine.grossCents, vat: t.orderLine.vatCents, menuItemId: t.orderLine.menuItemId })
      .from(t.orderLine)
      .innerJoin(t.orders, eq(t.orders.id, t.orderLine.orderId))
      .where(and(eq(t.orders.venueId, venue.id), eq(t.orders.status, "paid"), isNull(t.orders.invoiceId), gte(t.orders.paidAt, lo), lt(t.orders.paidAt, hi)));
    const moves = await tx
      .select({ cost: t.stockMovement.costCents, station: t.menuItem.station })
      .from(t.stockMovement)
      .leftJoin(t.menuItem, eq(t.menuItem.id, t.stockMovement.menuItemId))
      .where(and(eq(t.stockMovement.venueId, venue.id), gte(t.stockMovement.createdAt, lo), lt(t.stockMovement.createdAt, hi)));
    const dept = (st: string | null, nonMenu: boolean) => (nonMenu ? "other" : st === "bar" ? "bar" : st === "kitchen" ? "kitchen" : "other");
    const out: Record<string, { sales: number; cost: number }> = { bar: { sales: 0, cost: 0 }, kitchen: { sales: 0, cost: 0 }, other: { sales: 0, cost: 0 } };
    for (const l of lines) out[dept(l.station, !l.menuItemId)].sales += l.gross - l.vat;
    for (const m of moves) if (m.station && m.cost < 0) out[dept(m.station, false)].cost += -m.cost;
    return (["bar", "kitchen", "other"] as const).map((k) => ({ dept: k, ...out[k], margin: out[k].sales ? Math.round(((out[k].sales - out[k].cost) / out[k].sales) * 1000) / 10 : 0 }));
  });
}

/** Recent changes to the books (who did what), from the audit log. */
export async function booksHistory(venue: Venue) {
  return withTenant(venue.tenantId, async (tx) => {
    const rows = await tx.select().from(t.auditLog).where(eq(t.auditLog.tenantId, venue.tenantId)).orderBy(desc(t.auditLog.createdAt)).limit(200);
    const staff = await tx.select({ id: t.staffUser.id, name: t.staffUser.name }).from(t.staffUser).where(eq(t.staffUser.venueId, venue.id));
    return rows.filter((r) => /^(books_|payroll_|bank_|lock)/.test(r.action)).slice(0, 40).map((r) => ({ ...r, who: staff.find((s) => `staff:${s.id}` === r.actor)?.name ?? "Complete" }));
  });
}

/** Invoice by its pay-online token (public page). */
export async function invoiceByToken(token: string) {
  if (!/^[A-Za-z0-9_-]{20,40}$/.test(token)) return null;
  const [row] = await systemDb().select({ i: t.booksInvoice, v: t.venue }).from(t.booksInvoice).innerJoin(t.venue, eq(t.venue.id, t.booksInvoice.venueId)).where(eq(t.booksInvoice.payToken, token));
  return row ?? null;
}

/**
 * A customer pays an invoice online through the venue's own checkout. The payment is an order linked to the
 * invoice (no docket, no loyalty, not a sale in the books: it settles what the customer owes).
 */
export async function payInvoiceOnline(token: string, provider: PaymentProvider, appUrl: string) {
  const row = await invoiceByToken(token);
  if (!row || row.i.kind !== "invoice") throw new BooksError("Invoice not found");
  if (row.i.status !== "sent") throw new BooksError(row.i.status === "paid" ? "This invoice is paid. Thank you!" : "This invoice can't be paid");
  const venue = row.v as Venue, inv = row.i;
  const key = `invoice:${inv.id}:${Math.floor(Date.now() / 1_800_000)}`;
  const order = await withTenant(venue.tenantId, async (tx) => {
    const [dupe] = await tx.select().from(t.orders).where(eq(t.orders.idempotencyKey, key));
    if (dupe) return dupe;
    const [o] = await tx.insert(t.orders).values({ tenantId: venue.tenantId, venueId: venue.id, channel: "collect", customerId: null, membershipId: null, status: "pending_payment", grossCents: inv.totalCents, vat9Cents: 0, vat23Cents: 0, amountPaidCents: inv.totalCents, rewardableCents: 0, provider: provider.name, idempotencyKey: key, invoiceId: inv.id }).returning();
    await tx.insert(t.orderLine).values({ tenantId: venue.tenantId, orderId: o.id, menuItemId: null, name: `Invoice ${inv.number}`, qty: 1, unitPriceCents: inv.totalCents, grossCents: inv.totalCents, vatRate: 23, vatCents: 0, station: "bar", containsAlcohol: false });
    return o;
  });
  if (order.providerToken) return { orderId: order.id, checkout: { provider: provider.name, token: order.providerToken, publicKey: provider.publicKey, redirect: null } };
  const c = await startCheckout(venue, { id: "", name: inv.customer, email: inv.email || "customer@example.invalid" } as Customer, order, provider, appUrl);
  return { orderId: order.id, checkout: c.checkout };
}
