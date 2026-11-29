/**
 * Complete Books: hospitality accounting that keeps itself.
 *
 * Nothing is keyed in twice and nothing is synced: every journal is derived on demand from what the app
 * already records (orders, refunds, tips, points, deposits, stock movements, wages, Complete's invoices,
 * payouts) plus the few bills that never pass through the app (rent, power, repairs). One fixed chart of
 * accounts built for a bar, restaurant or hotel, so there's nothing to map. Amounts are cents; a line's
 * `amount` is positive for a debit and negative for a credit, and every journal sums to zero.
 */

export const CHART = {
  "1000": { name: "Card payments in transit", type: "asset" },
  "1010": { name: "Cash in the till", type: "asset" },
  "1020": { name: "Bank: Revolut Business", type: "asset" },
  "1021": { name: "Bank: myPOS account", type: "asset" },
  "1022": { name: "Bank: Alunafi", type: "asset" },
  "1023": { name: "Bank: other", type: "asset" },
  "1100": { name: "Due from Complete (points)", type: "asset" },
  "1110": { name: "Due from delivery and shop", type: "asset" },
  "1120": { name: "Room charges to collect", type: "asset" },
  "1130": { name: "Customers to collect (invoices)", type: "asset" },
  "1200": { name: "Stock", type: "asset" },
  "1300": { name: "VAT on purchases", type: "asset" },
  "1400": { name: "Equipment and fit-out", type: "asset" },
  "1410": { name: "Equipment written off to date", type: "asset" },
  "2000": { name: "VAT on sales", type: "liability" },
  "2100": { name: "Tips owed to staff", type: "liability" },
  "2200": { name: "Suppliers to pay", type: "liability" },
  "2300": { name: "Wages to pay", type: "liability" },
  "2310": { name: "PAYE, USC and PRSI to pay", type: "liability" },
  "2320": { name: "Other payroll deductions", type: "liability" },
  "2330": { name: "Expenses to repay staff", type: "liability" },
  "3000": { name: "Owner's capital and opening balances", type: "equity" },
  "4000": { name: "Food sales (9%)", type: "income" },
  "4010": { name: "Drink sales (23%)", type: "income" },
  "4020": { name: "Functions and other sales", type: "income" },
  "4800": { name: "Other income", type: "income" },
  "4900": { name: "Loyalty credit given", type: "income" },
  "5000": { name: "Cost of sales", type: "expense" },
  "5100": { name: "Waste", type: "expense" },
  "6000": { name: "Wages", type: "expense" },
  "6010": { name: "Employer PRSI", type: "expense" },
  "6100": { name: "Card fees", type: "expense" },
  "6200": { name: "Complete subscription and fees", type: "expense" },
  "6300": { name: "Rent and rates", type: "expense" },
  "6400": { name: "Light, heat and power", type: "expense" },
  "6500": { name: "Repairs and cleaning", type: "expense" },
  "6600": { name: "Music, TV and licences", type: "expense" },
  "6700": { name: "Marketing", type: "expense" },
  "6750": { name: "Meals, drinks and entertainment", type: "expense" },
  "6760": { name: "Travel and accommodation", type: "expense" },
  "6800": { name: "Depreciation", type: "expense" },
  "6900": { name: "Other costs", type: "expense" },
} as const;
export type Account = keyof typeof CHART;
export type AccountType = (typeof CHART)[Account]["type"];

/** Accounts a bill can be filed under, in plain words. */
export const BILL_CATEGORIES: Account[] = ["6300", "6400", "6500", "6600", "6700", "6750", "6760", "6900", "5000", "1400"];
/** Irish VAT rates a bill can carry. */
export const BILL_VAT_RATES = [0, 9, 13.5, 23] as const;

export interface JournalLine { account: Account; amount: number }
export interface Journal { date: string; source: string; ref: string; memo: string; lines: JournalLine[] }

const sum = (ls: JournalLine[]) => ls.reduce((s, l) => s + l.amount, 0);
const tidy = (j: Journal): Journal => ({ ...j, lines: j.lines.filter((l) => l.amount !== 0) });

export class BooksError extends Error {}

/** Throws if a journal doesn't balance: the ledger can never drift. */
export function assertBalanced(j: Journal) {
  if (sum(j.lines) !== 0) throw new BooksError(`Journal ${j.source}:${j.ref} is out by ${sum(j.lines)} cents`);
  return j;
}

// ---------------------------------------------------------------- sales

export interface BookOrder {
  id: string;
  number: number;
  /** how the bill was settled: card (myPOS/Revolut, online or terminal), cash, room, delivery/shop */
  provider: string;
  lines: { grossCents: number; vatCents: number; vatRate: number }[];
  creditUsedCents: number;
  walletCents: number;
  amountPaidCents: number;
  tipCents: number;
}

/** Where the money for a bill sits until it reaches the bank. */
export function settlementAccount(provider: string): Account {
  if (provider === "cash") return "1010";
  if (provider === "room") return "1120";
  if (["mypos", "revolut", "mypos_terminal", "mock"].includes(provider)) return "1000";
  return "1110"; // delivery platforms and the venue's own shop pay out separately
}

/**
 * A paid bill: sales by VAT rate (net), VAT owed, tips owed to staff, and where the money is (card
 * in transit, till cash, room ledger, Complete for points). Loyalty credit is a discount on sales.
 */
export function saleJournal(o: BookOrder, date: string, sign: 1 | -1 = 1): Journal {
  const net = (rate: number) => o.lines.filter((l) => (rate === 9 ? l.vatRate === 9 : l.vatRate !== 9)).reduce((s, l) => s + l.grossCents - l.vatCents, 0);
  const vat = o.lines.reduce((s, l) => s + l.vatCents, 0);
  const j: Journal = {
    date,
    source: sign === 1 ? "sale" : "refund",
    ref: o.id,
    memo: `${sign === 1 ? "Order" : "Refund of order"} #${o.number}`,
    lines: [
      { account: settlementAccount(o.provider), amount: sign * o.amountPaidCents },
      { account: "1100", amount: sign * o.walletCents },
      { account: "4900", amount: sign * o.creditUsedCents },
      { account: "4000", amount: -sign * net(9) },
      { account: "4010", amount: -sign * net(23) },
      { account: "2000", amount: -sign * vat },
      { account: "2100", amount: -sign * o.tipCents },
    ],
  };
  return assertBalanced(tidy(j));
}

// ---------------------------------------------------------------- stock

export interface BookStockMove { id: string; kind: "delivery" | "sale" | "till_sale" | "refund" | "waste" | "count"; costCents: number; vatCents?: number }

/** Deliveries come in at cost (owed to the supplier, VAT reclaimable); sales, waste and counts move stock out at cost. */
export function stockJournal(m: BookStockMove, date: string): Journal | null {
  const c = m.costCents;
  if (!c && !m.vatCents) return null;
  const pair = (other: Account, memo: string): Journal => ({ date, source: "stock", ref: m.id, memo, lines: [{ account: "1200", amount: c }, { account: other, amount: -c }] });
  if (m.kind === "delivery") return assertBalanced(tidy({ date, source: "delivery", ref: m.id, memo: "Delivery", lines: [{ account: "1200", amount: c }, { account: "1300", amount: m.vatCents ?? 0 }, { account: "2200", amount: -(c + (m.vatCents ?? 0)) }] }));
  if (m.kind === "waste") return assertBalanced(pair("5100", "Waste"));
  if (m.kind === "count") return assertBalanced(pair("5000", "Stock count adjustment"));
  return assertBalanced(pair("5000", m.kind === "refund" ? "Stock back from a refund" : "Stock used in sales"));
}

// ---------------------------------------------------------------- purchases, wages, payouts

export interface BookBill { id: string; supplier: string; account: Account; netCents: number; vatCents: number; paidAt: string | null }

/** A bill from outside the app (rent, power, repairs). Owed to the supplier until paid from the bank. */
export function billJournals(b: BookBill & { paidFrom?: Account | null; staffClaim?: boolean }, date: string): Journal[] {
  // A staff member's expense claim is owed to them; everything else to a supplier.
  const owed: Account = b.staffClaim ? "2330" : "2200";
  const out: Journal[] = [assertBalanced(tidy({ date, source: b.staffClaim ? "expense_claim" : "bill", ref: b.id, memo: b.supplier, lines: [{ account: b.account, amount: b.netCents }, { account: "1300", amount: b.vatCents }, { account: owed, amount: -(b.netCents + b.vatCents) }] }))];
  // A bill matched to a bank line is paid by that line's journal; one only marked paid comes from the main bank.
  if (b.paidAt && b.paidFrom !== null) out.push(assertBalanced({ date: b.paidAt, source: "bill_paid", ref: b.id, memo: `Paid ${b.supplier}`, lines: [{ account: owed, amount: b.netCents + b.vatCents }, { account: b.paidFrom ?? "1020", amount: -(b.netCents + b.vatCents) }] }));
  return out;
}

/** Wages earned from clock-ins (gross pay) and the tips shared out to staff with them. */
export function wagesJournal(ref: string, date: string, grossCents: number, tipsCents: number): Journal | null {
  if (!grossCents && !tipsCents) return null;
  return assertBalanced(tidy({ date, source: "wages", ref, memo: "Wages from clock-ins", lines: [{ account: "6000", amount: grossCents }, { account: "2100", amount: tipsCents }, { account: "2300", amount: -(grossCents + tipsCents) }] }));
}

/** Complete's own monthly invoice to the venue (subscription and app fee). */
export function completeInvoiceJournal(ref: string, date: string, feesExVatCents: number, vatCents: number): Journal {
  return assertBalanced(tidy({ date, source: "complete_invoice", ref, memo: "Complete invoice", lines: [{ account: "6200", amount: feesExVatCents }, { account: "1300", amount: vatCents }, { account: "2200", amount: -(feesExVatCents + vatCents) }] }));
}

/** A card payout landing in the bank: the difference from the day's card takings is the provider's fee. */
export function payoutJournal(ref: string, date: string, takingsCents: number, receivedCents: number): Journal {
  return assertBalanced(tidy({ date, source: "payout", ref, memo: "Card payout", lines: [{ account: "1020", amount: receivedCents }, { account: "6100", amount: takingsCents - receivedCents }, { account: "1000", amount: -takingsCents }] }));
}

/** Complete paying the venue for points spent there. */
export function pointsSettledJournal(ref: string, date: string, cents: number): Journal {
  return assertBalanced({ date, source: "points_settled", ref, memo: "Complete Points paid out", lines: [{ account: "1020", amount: cents }, { account: "1100", amount: -cents }] });
}

// ---------------------------------------------------------------- reports

export function trialBalance(js: Journal[]) {
  const t = new Map<Account, number>();
  for (const j of js) for (const l of j.lines) t.set(l.account, (t.get(l.account) ?? 0) + l.amount);
  return t;
}

/** Profit and loss for the journals given (income shown positive). */
export function profitAndLoss(js: Journal[]) {
  const tb = trialBalance(js);
  const rows = (Object.keys(CHART) as Account[]).filter((a) => CHART[a].type === "income" || CHART[a].type === "expense").map((a) => ({ account: a, name: CHART[a].name, type: CHART[a].type, cents: CHART[a].type === "income" ? -(tb.get(a) ?? 0) : tb.get(a) ?? 0 })).filter((r) => r.cents !== 0);
  const income = rows.filter((r) => r.type === "income").reduce((s, r) => s + r.cents, 0);
  const costOfSales = rows.filter((r) => r.account === "5000" || r.account === "5100").reduce((s, r) => s + r.cents, 0);
  const overheads = rows.filter((r) => r.type === "expense" && r.account !== "5000" && r.account !== "5100").reduce((s, r) => s + r.cents, 0);
  return { rows, income, costOfSales, grossProfit: income - costOfSales, overheads, profit: income - costOfSales - overheads, grossMarginPct: income ? Math.round(((income - costOfSales) / income) * 1000) / 10 : 0 };
}

/** What the business owns and owes from all journals to date. Profit to date balances it. */
export function balanceSheet(js: Journal[]) {
  const tb = trialBalance(js);
  const pick = (type: AccountType) => (Object.keys(CHART) as Account[]).filter((a) => CHART[a].type === type).map((a) => ({ account: a, name: CHART[a].name, cents: (type === "asset" ? 1 : -1) * (tb.get(a) ?? 0) })).filter((r) => r.cents !== 0);
  const assets = pick("asset"), liabilities = pick("liability"), capital = pick("equity");
  const totalAssets = assets.reduce((s, r) => s + r.cents, 0), totalLiabilities = liabilities.reduce((s, r) => s + r.cents, 0);
  const capitalCents = capital.reduce((s, r) => s + r.cents, 0);
  // net assets = capital and opening balances + profit to date
  return { assets, liabilities, totalAssets, totalLiabilities, equity: totalAssets - totalLiabilities, capitalCents, profitToDate: totalAssets - totalLiabilities - capitalCents };
}

/** Irish VAT returns are two-monthly: Jan–Feb, Mar–Apr, … Nov–Dec. */
export function vatPeriod(date: string) {
  const [y, m] = date.split("-").map(Number);
  const start = m % 2 === 1 ? m : m - 1;
  const pad = (n: number) => String(n).padStart(2, "0");
  const endMonth = start + 1, lastDay = new Date(Date.UTC(y, endMonth, 0)).getUTCDate();
  return { key: `${y}-${pad(start)}`, from: `${y}-${pad(start)}-01`, to: `${y}-${pad(endMonth)}-${pad(lastDay)}`, label: `${new Date(Date.UTC(y, start - 1, 1)).toLocaleString("en-IE", { month: "short", timeZone: "UTC" })}–${new Date(Date.UTC(y, endMonth - 1, 1)).toLocaleString("en-IE", { month: "short", year: "numeric", timeZone: "UTC" })}`, dueBy: `${endMonth === 12 ? y + 1 : y}-${pad(endMonth === 12 ? 1 : endMonth + 1)}-23` };
}

/** The VAT3 figures for a period's journals: T1 VAT on sales, T2 VAT on purchases, T3 payable or T4 repayable. Whole euro, as ROS asks. */
export function vat3(js: Journal[]) {
  const tb = trialBalance(js);
  const t1 = Math.round(-(tb.get("2000") ?? 0) / 100) || 0, t2 = Math.round((tb.get("1300") ?? 0) / 100) || 0; // never "-0"
  return { T1: t1, T2: t2, T3: Math.max(0, t1 - t2), T4: Math.max(0, t2 - t1) };
}

/** Every journal line as CSV, for the accountant (opens in Excel; imports into any accounts package). */
export function journalCsv(js: Journal[]) {
  const q = (v: string) => `"${v.replace(/"/g, '""')}"`;
  const rows = js.flatMap((j) => j.lines.map((l) => [j.date, j.source, j.ref, q(j.memo), l.account, q(CHART[l.account].name), l.amount > 0 ? (l.amount / 100).toFixed(2) : "", l.amount < 0 ? (-l.amount / 100).toFixed(2) : ""].join(",")));
  return ["Date,Source,Reference,Description,Account,Account name,Debit,Credit", ...rows].join("\r\n") + "\r\n";
}

/** VAT on a bill from its net and rate (half-up), so managers type one figure. */
export const vatOnNet = (netCents: number, rate: number) => Math.round((netCents * rate) / 100);
