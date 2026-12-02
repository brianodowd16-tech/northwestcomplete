/**
 * Complete Books, part two: banks, reconciliation, sales invoices, manual journals, payroll runs and
 * the accountant's reports. Pure functions; the database layer only loads rows and saves choices.
 */
import { assertBalanced, BooksError, CHART, type Account, type Journal, type JournalLine } from "./books";

// ---------------------------------------------------------------- banks

export const BANKS = {
  revolut_business: { name: "Revolut Business", account: "1020", feed: "api" },
  mypos: { name: "myPOS account", account: "1021", feed: "statement" },
  alunafi: { name: "Alunafi", account: "1022", feed: "statement" },
  other: { name: "Other bank (AIB, Bank of Ireland, PTSB…)", account: "1023", feed: "statement" },
} as const satisfies Record<string, { name: string; account: Account; feed: "api" | "statement" }>;
export type BankKind = keyof typeof BANKS;
export const BANK_ACCOUNTS = Object.values(BANKS).map((b) => b.account) as Account[];

export interface StatementLine { externalId: string; date: string; amountCents: number; description: string }

const cents = (v: string) => {
  const s = v.replace(/[€\s]/g, "").replace(/^\((.*)\)$/, "-$1");
  // 1.234,56 (European) or 1,234.56
  const norm = /,\d{1,2}$/.test(s) ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, "");
  const n = Number(norm);
  return Number.isFinite(n) ? Math.round(n * 100) : NaN;
};
const isoDate = (v: string) => {
  const t = v.trim().slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(t)) return t;
  const m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/.exec(t); // Irish/European day first
  if (m) return `${m[3].length === 2 ? "20" + m[3] : m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  return "";
};
const hash = (s: string) => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0).toString(36);
};

/**
 * Reads a bank statement: ISO 20022 camt.053 XML (what most EU banks and EMIs, Alunafi included, export)
 * or a CSV with a date, a description and either an amount or money in/out columns. Each line gets a
 * stable id so uploading the same statement twice adds nothing.
 */
export function parseStatement(text: string): StatementLine[] {
  const src = text.replace(/^﻿/, "").trim();
  if (src.startsWith("<")) return parseCamt(src);
  const rows = src.split(/\r?\n/).filter((l) => l.trim());
  if (rows.length < 2) throw new BooksError("The statement has no lines");
  const sep = [",", ";", "\t"].sort((a, b) => rows[0].split(b).length - rows[0].split(a).length)[0];
  const split = (l: string) => {
    const out: string[] = [];
    let cur = "", q = false;
    for (const ch of l) {
      if (ch === '"') q = !q;
      else if (ch === sep && !q) (out.push(cur), (cur = ""));
      else cur += ch;
    }
    out.push(cur);
    return out.map((c) => c.trim());
  };
  const head = split(rows[0]).map((h) => h.toLowerCase());
  // Exact headings first; then longer names inside a heading (short ones like "in" would match "booking date").
  const col = (...names: string[]) => {
    const exact = head.findIndex((h) => names.includes(h));
    return exact >= 0 ? exact : head.findIndex((h) => names.some((n) => n.length > 4 && h.includes(n)));
  };
  const d = col("completed date", "date", "booking date", "value date"), desc = col("description", "details", "narrative", "reference", "payee");
  const amt = col("amount"), cin = col("money in", "credit", "paid in", "in"), cout = col("money out", "debit", "paid out", "out");
  const ref = head.findIndex((h) => h === "id" || h === "transaction id");
  if (d < 0 || (amt < 0 && (cin < 0 || cout < 0))) throw new BooksError("Couldn't find the date and amount columns. Export the statement as CSV with headings");
  const lines: StatementLine[] = [];
  for (const r of rows.slice(1)) {
    const c = split(r);
    const date = isoDate(c[d] ?? "");
    const value = amt >= 0 ? cents(c[amt] ?? "") : (cents(c[cin] || "0") || 0) - Math.abs(cents(c[cout] || "0") || 0);
    if (!date || !Number.isFinite(value) || value === 0) continue;
    const description = (desc >= 0 ? c[desc] : "").slice(0, 200);
    lines.push({ externalId: ref >= 0 && c[ref] && ref !== desc ? `id:${c[ref]}` : `h:${hash(`${date}|${value}|${description}|${lines.length}`)}`, date, amountCents: value, description });
  }
  return lines;
}

function parseCamt(xml: string): StatementLine[] {
  const out: StatementLine[] = [];
  const tag = (s: string, t: string) => new RegExp(`<(?:\\w+:)?${t}[^>]*>([\\s\\S]*?)</(?:\\w+:)?${t}>`).exec(s)?.[1]?.trim() ?? "";
  for (const m of xml.matchAll(/<(?:\w+:)?Ntry>([\s\S]*?)<\/(?:\w+:)?Ntry>/g)) {
    const e = m[1];
    const amount = cents(tag(e, "Amt"));
    const sign = tag(e, "CdtDbtInd") === "DBIT" ? -1 : 1;
    const date = isoDate(tag(tag(e, "BookgDt"), "Dt") || tag(tag(e, "BookgDt"), "DtTm") || tag(tag(e, "ValDt"), "Dt"));
    const description = (tag(e, "Ustrd") || tag(e, "AddtlNtryInf") || tag(e, "Nm")).replace(/\s+/g, " ").slice(0, 200);
    const id = tag(e, "AcctSvcrRef") || tag(e, "NtryRef");
    if (!date || !Number.isFinite(amount) || !amount) continue;
    out.push({ externalId: id ? `id:${id}` : `h:${hash(`${date}|${amount * sign}|${description}|${out.length}`)}`, date, amountCents: amount * sign, description });
  }
  if (!out.length) throw new BooksError("No transactions found in the statement");
  return out;
}

// ---------------------------------------------------------------- reconciliation

/** Something a bank line could settle: a card payout, a bill, an invoice, wages, Revenue, a transfer. */
export interface Candidate {
  kind: "payout" | "bill" | "invoice" | "wages" | "revenue" | "transfer";
  ref: string;
  /** signed as it should appear on the statement (money in positive) */
  amountCents: number;
  date: string;
  label: string;
  /** a payout may arrive short by the provider's fee, up to this share */
  feeTolerance?: number;
}

const days = (a: string, b: string) => Math.abs(Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86_400_000;

/** The best match for one bank line, or null. Exact amounts win; payouts may be short by their fee; nearest date wins. */
export function suggestMatch(line: StatementLine, candidates: Candidate[]): Candidate | null {
  const fits = candidates.filter((c) => {
    if (Math.sign(c.amountCents) !== Math.sign(line.amountCents)) return false;
    const window = c.kind === "payout" ? 5 : c.kind === "transfer" ? 3 : 45;
    if (days(c.date, line.date) > window || (c.kind === "payout" && line.date < c.date)) return false;
    if (c.amountCents === line.amountCents) return true;
    return c.kind === "payout" && line.amountCents < c.amountCents && line.amountCents >= Math.floor(c.amountCents * (1 - (c.feeTolerance ?? 0.03)));
  });
  return fits.sort((a, b) => Number(b.amountCents === line.amountCents) - Number(a.amountCents === line.amountCents) || days(a.date, line.date) - days(b.date, line.date))[0] ?? null;
}

export interface BankRule { contains: string; account: Account; vatRate: number }
/** A manager's rule ("ESB" → light, heat and power, 13.5%), first match wins. */
export const ruleFor = (description: string, rules: BankRule[]) => rules.find((r) => r.contains && description.toLowerCase().includes(r.contains.toLowerCase())) ?? null;

/** The journal for a reconciled bank line. */
export function bankLineJournal(
  bankAccount: Account,
  line: { id: string; date: string; amountCents: number; description: string },
  how: { kind: "payout"; clearing: Account; expectedCents: number } | { kind: "settle"; account: Account } | { kind: "categorise"; account: Account; vatRate: number } | { kind: "transfer"; to: Account },
): Journal {
  const a = line.amountCents;
  const base = { date: line.date, source: "bank", ref: line.id, memo: line.description || "Bank" };
  let lines: JournalLine[];
  if (how.kind === "payout") lines = [{ account: bankAccount, amount: a }, { account: "6100", amount: how.expectedCents - a }, { account: how.clearing, amount: -how.expectedCents }];
  else if (how.kind === "settle") lines = [{ account: bankAccount, amount: a }, { account: how.account, amount: -a }];
  else if (how.kind === "transfer") lines = [{ account: bankAccount, amount: a }, { account: how.to, amount: -a }];
  else {
    // Spend (or money in) with VAT inside the amount: the VAT part goes to the VAT account.
    const vat = Math.round((Math.abs(a) * how.vatRate) / (100 + how.vatRate)) * Math.sign(a);
    const vatAccount: Account = a < 0 ? "1300" : "2000";
    lines = [{ account: bankAccount, amount: a }, { account: vatAccount, amount: -vat }, { account: how.account, amount: -(a - vat) }];
  }
  return assertBalanced({ ...base, lines: lines.filter((l) => l.amount !== 0) });
}

// ---------------------------------------------------------------- sales invoices

export interface InvoiceLine { description: string; netCents: number; vatRate: number }
export function invoiceTotals(lines: InvoiceLine[]) {
  const net = lines.reduce((s, l) => s + l.netCents, 0);
  const vat = lines.reduce((s, l) => s + Math.round((l.netCents * l.vatRate) / 100), 0);
  return { netCents: net, vatCents: vat, totalCents: net + vat };
}
/** A sales invoice (a function, a wedding balance, a corporate account): owed until the money arrives. */
export function invoiceJournal(id: string, number: string, date: string, customer: string, lines: InvoiceLine[]): Journal {
  const t = invoiceTotals(lines);
  return assertBalanced({ date, source: "invoice", ref: id, memo: `Invoice ${number} · ${customer}`, lines: [{ account: "1130", amount: t.totalCents }, { account: "4020", amount: -t.netCents }, { account: "2000", amount: -t.vatCents }].filter((l) => l.amount !== 0) as JournalLine[] });
}

// ---------------------------------------------------------------- manual journals

/** An accountant's journal or opening balances. Must balance and can't touch bank accounts (those come from the bank). */
export function manualJournal(id: string, date: string, memo: string, lines: JournalLine[], opts: { opening?: boolean } = {}): Journal {
  if (!lines.length) throw new BooksError("Add at least two lines");
  for (const l of lines) if (!(l.account in CHART)) throw new BooksError(`Unknown account ${l.account}`);
  if (!opts.opening && lines.some((l) => BANK_ACCOUNTS.includes(l.account))) throw new BooksError("Bank accounts only change through bank lines (or opening balances)");
  return assertBalanced({ date, source: opts.opening ? "opening" : "journal", ref: id, memo: memo || "Journal", lines: lines.filter((l) => l.amount !== 0) });
}

// ---------------------------------------------------------------- payroll

/** Revenue-approved payroll software Complete works with, and how: Complete sends hours and pay, the run's totals come back into Books. */
export const PAYROLL_DIRECTORY = [
  { id: "brightpay", name: "BrightPay", sends: "Timesheet import file (hours and pay by employee)", how: "Payroll page: BrightPay file, or send automatically by email", site: "https://www.brightpay.ie" },
  { id: "thesaurus", name: "Thesaurus Payroll Manager", sends: "Pay elements import file", how: "Payroll page: Thesaurus file", site: "https://www.thesaurus.ie" },
  { id: "sage", name: "Sage Payroll (Ireland)", sends: "Payments import file", how: "Payroll page: Sage file", site: "https://www.sage.com/en-ie/" },
  { id: "collsoft", name: "Collsoft Payroll", sends: "Generic CSV (hours and pay)", how: "Payroll page: generic file", site: "https://www.collsoft.ie" },
  { id: "deel", name: "Deel", sends: "Timesheets and tips, straight through Deel's API", how: "Integrations → Deel", site: "https://www.deel.com" },
  { id: "bureau", name: "Payroll bureau (e.g. Bubble)", sends: "Hours and pay by employee (generic CSV)", how: "Books: paste the bureau's pay run totals (CSV)", site: "https://www.bubble.ie" },
  { id: "bizimply", name: "Bizimply", sends: "Daily sales by SFTP (hours stay in Bizimply)", how: "Integrations → Bizimply", site: "https://www.bizimply.com" },
] as const;
export type PayrollProviderId = (typeof PAYROLL_DIRECTORY)[number]["id"];

export interface PayrollRun { id: string; periodEnd: string; payDate: string; grossCents: number; tipsCents: number; employerPrsiCents: number; payeCents: number; uscCents: number; employeePrsiCents: number; otherDeductionsCents: number; netCents: number }

/** Checks a run's figures add up: gross = net + PAYE + USC + employee PRSI + other deductions. */
export function checkPayrollRun(r: Omit<PayrollRun, "id" | "periodEnd" | "payDate">) {
  const vals = [r.grossCents, r.tipsCents, r.employerPrsiCents, r.payeCents, r.uscCents, r.employeePrsiCents, r.otherDeductionsCents, r.netCents];
  if (vals.some((v) => !Number.isInteger(v))) throw new BooksError("Amounts must be in cents");
  // PAYE, USC and employee PRSI can be refunds in a week (a cumulative basis catching up); everything else can't go below zero
  if ([r.grossCents, r.tipsCents, r.employerPrsiCents, r.otherDeductionsCents, r.netCents].some((v) => v < 0)) throw new BooksError("Amounts can't be negative");
  if (r.tipsCents > r.grossCents) throw new BooksError("Tips can't be more than gross pay");
  const diff = r.grossCents - (r.netCents + r.payeCents + r.uscCents + r.employeePrsiCents + r.otherDeductionsCents);
  if (diff !== 0) throw new BooksError(`Gross pay doesn't equal net pay plus deductions (out by €${(diff / 100).toFixed(2)}): check the run summary`);
}

const PAYRUN_COLUMNS = ["period_start", "period_end", "pay_date", "gross_cents", "paye_cents", "usc_cents", "employee_prsi_cents", "other_deductions_cents", "net_cents", "employer_prsi_cents"] as const;

/**
 * Pay run totals from a payroll bureau, one row per run (header row first; amounts in cents; an optional
 * tips_cents column). Totals only: never names or PPS numbers. Each row is checked like a hand-entered run.
 */
export function parsePayRunsCsv(text: string) {
  const rows = text.trim().split(/\r?\n/).map((l) => l.split(",").map((c) => c.trim().replace(/^"|"$/g, "")));
  const head = (rows.shift() ?? []).map((h) => h.toLowerCase());
  const miss = PAYRUN_COLUMNS.filter((c) => !head.includes(c));
  if (miss.length) throw new BooksError(`The file needs these columns: ${miss.join(", ")}`);
  if (head.some((h) => /pps|name|iban/.test(h))) throw new BooksError("Totals only, please: leave names, PPS numbers and bank details out");
  const at = (r: string[], c: string) => r[head.indexOf(c)] ?? "";
  const int = (v: string, what: string) => {
    if (!/^-?\d+$/.test(v)) throw new BooksError(`${what} must be whole cents (got "${v.slice(0, 20)}")`);
    return Number(v);
  };
  return rows.filter((r) => r.some((c) => c)).map((r, i) => {
    const run = {
      periodStart: at(r, "period_start"), periodEnd: at(r, "period_end"), payDate: at(r, "pay_date") || at(r, "period_end"),
      grossCents: int(at(r, "gross_cents"), `Row ${i + 2} gross`), tipsCents: head.includes("tips_cents") ? int(at(r, "tips_cents") || "0", `Row ${i + 2} tips`) : 0,
      payeCents: int(at(r, "paye_cents"), `Row ${i + 2} PAYE`), uscCents: int(at(r, "usc_cents"), `Row ${i + 2} USC`), employeePrsiCents: int(at(r, "employee_prsi_cents"), `Row ${i + 2} employee PRSI`),
      otherDeductionsCents: int(at(r, "other_deductions_cents"), `Row ${i + 2} other deductions`), netCents: int(at(r, "net_cents"), `Row ${i + 2} net`), employerPrsiCents: int(at(r, "employer_prsi_cents"), `Row ${i + 2} employer PRSI`),
    };
    for (const d of [run.periodStart, run.periodEnd, run.payDate]) if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) throw new BooksError(`Row ${i + 2}: dates as YYYY-MM-DD`);
    checkPayrollRun(run);
    return run;
  });
}

/** A pay run from the payroll software: wages and employer PRSI as costs; net pay, Revenue and other deductions owed until paid. Tips paid through payroll clear the tips owed. */
export function payrollRunJournal(r: PayrollRun): Journal {
  checkPayrollRun(r);
  const revenue = r.payeCents + r.uscCents + r.employeePrsiCents + r.employerPrsiCents;
  return assertBalanced({
    date: r.periodEnd,
    source: "payroll",
    ref: r.id,
    memo: `Pay run to ${r.periodEnd}`,
    lines: ([
      { account: "6000", amount: r.grossCents - r.tipsCents },
      { account: "2100", amount: r.tipsCents },
      { account: "6010", amount: r.employerPrsiCents },
      { account: "2300", amount: -r.netCents },
      { account: "2310", amount: -revenue },
      { account: "2320", amount: -r.otherDeductionsCents },
    ] as JournalLine[]).filter((l) => l.amount !== 0),
  });
}

// ---------------------------------------------------------------- reports

/** Every account with its debit or credit balance: the trial balance, which always nets to zero. */
export function trialBalanceRows(js: Journal[]) {
  const t = new Map<Account, number>();
  for (const j of js) for (const l of j.lines) t.set(l.account, (t.get(l.account) ?? 0) + l.amount);
  const rows = (Object.keys(CHART) as Account[]).filter((a) => t.get(a)).map((a) => ({ account: a, name: CHART[a].name, debit: Math.max(0, t.get(a)!), credit: Math.max(0, -t.get(a)!) }));
  return { rows, debit: rows.reduce((s, r) => s + r.debit, 0), credit: rows.reduce((s, r) => s + r.credit, 0) };
}

/** One account's lines with a running balance (the general ledger), opening balance first. */
export function accountLedger(js: Journal[], account: Account, from: string) {
  let balance = 0;
  const opening = js.filter((j) => j.date < from).reduce((s, j) => s + j.lines.filter((l) => l.account === account).reduce((a, l) => a + l.amount, 0), 0);
  balance = opening;
  const rows = js.filter((j) => j.date >= from).flatMap((j) => j.lines.filter((l) => l.account === account).map((l) => ({ date: j.date, memo: j.memo, source: j.source, amount: l.amount, balance: (balance += l.amount) })));
  return { opening, rows, closing: balance };
}

/** Who owes, or is owed, by age: current, 31–60, 61–90 and over 90 days. */
export function aged(items: { name: string; date: string; outstandingCents: number }[], today: string) {
  const buckets = { current: 0, d60: 0, d90: 0, older: 0 };
  const rows = items.filter((i) => i.outstandingCents > 0).map((i) => {
    const age = days(i.date, today);
    const b = age <= 30 ? "current" : age <= 60 ? "d60" : age <= 90 ? "d90" : "older";
    buckets[b] += i.outstandingCents;
    return { ...i, age: Math.round(age), bucket: b };
  });
  return { rows: rows.sort((a, b) => b.age - a.age), buckets, total: rows.reduce((s, r) => s + r.outstandingCents, 0) };
}

// ---------------------------------------------------------------- credit notes, online payments, assets, claims

/** A credit note: the reverse of an invoice (sales and VAT down, the customer owes less). */
export function creditNoteJournal(id: string, number: string, date: string, customer: string, lines: InvoiceLine[]): Journal {
  const j = invoiceJournal(id, number, date, customer, lines);
  return assertBalanced({ ...j, source: "credit_note", memo: `Credit note ${number} · ${customer}`, lines: j.lines.map((l) => ({ ...l, amount: -l.amount })) });
}

/** A customer paying an invoice online by card: money in transit, owed amount cleared. */
export function invoicePaidOnlineJournal(orderId: string, date: string, number: string, cents: number): Journal {
  return assertBalanced({ date, source: "invoice_paid", ref: orderId, memo: `Paid online: ${number}`, lines: [{ account: "1000", amount: cents }, { account: "1130", amount: -cents }] });
}

/** Straight-line depreciation: one journal per month end from the month after purchase, the last month taking any remainder. */
export function depreciationJournals(assetId: string, name: string, costCents: number, purchaseDate: string, lifeMonths: number, from: string, to: string): Journal[] {
  if (!(lifeMonths > 0) || costCents <= 0) return [];
  const per = Math.floor(costCents / lifeMonths);
  const out: Journal[] = [];
  const [y, m] = purchaseDate.split("-").map(Number);
  for (let k = 1; k <= lifeMonths; k++) {
    const end = new Date(Date.UTC(y, m + k, 0)).toISOString().slice(0, 10);
    if (end > to) break;
    if (end < from) continue;
    const amount = k === lifeMonths ? costCents - per * (lifeMonths - 1) : per;
    out.push(assertBalanced({ date: end, source: "depreciation", ref: `${assetId}:${k}`, memo: `Depreciation: ${name}`, lines: [{ account: "6800", amount }, { account: "1410", amount: -amount }] }));
  }
  return out;
}

/** What each P&L line is budgeted for over a number of months, against actual. */
export function budgetVsActual(actual: { account: Account; name: string; cents: number; type: string }[], budgets: { account: string; monthlyCents: number }[], months: number) {
  const accts = new Set([...actual.map((a) => a.account as string), ...budgets.map((b) => b.account)]);
  return [...accts].map((a) => {
    const act = actual.find((x) => x.account === a)?.cents ?? 0;
    const bud = (budgets.find((b) => b.account === a)?.monthlyCents ?? 0) * months;
    return { account: a as Account, name: CHART[a as Account]?.name ?? a, actual: act, budget: bud, variance: act - bud };
  });
}

/** The next 30 days of cash: today's bank balances, plus invoices due in, less bills and wages due out. */
export function cashForecast(banksCents: number, receivable: { date: string; cents: number }[], payable: { date: string; cents: number }[], today: string, days = 30) {
  const end = new Date(Date.parse(`${today}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
  const inn = receivable.filter((r) => r.date <= end).reduce((s, r) => s + r.cents, 0);
  const out = payable.filter((p) => p.date <= end).reduce((s, p) => s + p.cents, 0);
  return { todayCents: banksCents, inCents: inn, outCents: out, endCents: banksCents + inn - out, endDate: end };
}

// ---------------------------------------------------------------- business spending (digital receipts)

/**
 * Irish VAT law (VAT Consolidation Act 2010, s.60) doesn't allow VAT back on food, drink, accommodation
 * or entertainment, so those are booked at their full cost with no VAT reclaimed.
 */
export const NO_VAT_BACK: Account[] = ["6750", "6760"];

export interface ReceiptLine { name: string; grossCents: number; vatCents: number; vatRate: number; station: "bar" | "kitchen" | null; kind?: "room" | "other" }

/**
 * Classifies a purchase made at another business on Complete: meals and drinks, rooms, or other costs, each at
 * its VAT treatment. Returns one bill line per account (cost and reclaimable VAT), in cents.
 */
export function classifyPurchase(lines: ReceiptLine[]) {
  const by = new Map<Account, { net: number; vat: number; gross: number }>();
  for (const l of lines) {
    const account: Account = l.kind === "room" ? "6760" : l.station === "bar" || l.station === "kitchen" ? "6750" : "6900";
    const cur = by.get(account) ?? { net: 0, vat: 0, gross: 0 };
    cur.gross += l.grossCents;
    cur.vat += l.vatCents;
    cur.net += l.grossCents - l.vatCents;
    by.set(account, cur);
  }
  return [...by.entries()].map(([account, v]) => (NO_VAT_BACK.includes(account) ? { account, netCents: v.gross, vatCents: 0 } : { account, netCents: v.net, vatCents: v.vat }));
}

/** Default business units for a hospitality business; each business can rename or add its own. */
export const DEFAULT_UNITS = ["Bar", "Kitchen", "Rooms", "Events", "Admin"];
