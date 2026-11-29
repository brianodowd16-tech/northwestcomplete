import { BANKS, BooksError, CHART, PAYROLL_DIRECTORY, checkPayrollRun, invoiceTotals, localDate, manualJournal, ruleFor, suggestMatch, type Account, type BankKind, type Candidate, type StatementLine } from "@round/core";
import { and, asc, desc, eq, isNull, ne } from "drizzle-orm";
import { dayCardTakings } from "./connect";
import { withTenant } from "./index";
import { queueEmail } from "./platform";
import * as t from "./schema";
import type { Staff, Venue } from "./services";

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
    for (const b of await tx.select().from(t.booksBill).where(and(eq(t.booksBill.venueId, venue.id), isNull(t.booksBill.paidAt))))
      out.push({ kind: "bill", ref: `bill:${b.id}`, amountCents: -(b.netCents + b.vatCents), date: b.date, label: `Bill: ${b.supplier}` });
    for (const i of await tx.select().from(t.booksInvoice).where(and(eq(t.booksInvoice.venueId, venue.id), eq(t.booksInvoice.status, "sent"))))
      out.push({ kind: "invoice", ref: `invoice:${i.id}`, amountCents: i.totalCents, date: i.date, label: `Invoice ${i.number}: ${i.customer}` });
    for (const r of await tx.select().from(t.payrollRun).where(eq(t.payrollRun.venueId, venue.id))) {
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

export async function createInvoice(staff: Staff, venue: Venue, input: { customer: string; email?: string; date: string; dueDays?: number; lines: { description: string; netCents: number; vatRate: number }[] }) {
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
    const n = (await tx.select({ id: t.booksInvoice.id }).from(t.booksInvoice).where(eq(t.booksInvoice.venueId, venue.id))).length + 1;
    const [row] = await tx.insert(t.booksInvoice).values({ tenantId: venue.tenantId, venueId: venue.id, number: `INV-${String(n).padStart(4, "0")}`, customer, email: String(input.email ?? "").trim().slice(0, 200), date: input.date, dueDate: due, lines, totalCents: tot.totalCents }).returning();
    return row;
  });
  if (inv.email) {
    const e = (c: number) => `€${(c / 100).toFixed(2)}`;
    const text = `Invoice ${inv.number} from ${venue.name}${venue.vatNumber ? ` (VAT ${venue.vatNumber})` : ""}\nTo: ${customer}\nDate: ${inv.date} · Due: ${due}\n\n${lines.map((l) => `${l.description}: ${e(l.netCents)} + VAT ${l.vatRate}%`).join("\n")}\n\nNet ${e(tot.netCents)} · VAT ${e(tot.vatCents)} · Total ${e(tot.totalCents)}\n\nPlease pay by bank transfer quoting ${inv.number}. Thank you!`;
    await queueEmail({ to: inv.email, subject: `Invoice ${inv.number} from ${venue.name}: ${e(tot.totalCents)}`, text, dedupeKey: `books-invoice:${inv.id}` });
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


