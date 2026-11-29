import { describe, expect, it } from "vitest";
import { balanceSheet, profitAndLoss } from "./books";
import { accountLedger, aged, bankLineJournal, checkPayrollRun, invoiceJournal, manualJournal, parseStatement, payrollRunJournal, ruleFor, suggestMatch, trialBalanceRows } from "./ledger";

describe("bank statements", () => {
  it("reads a Revolut/AIB style CSV with one amount column, and the same file twice gives the same ids", () => {
    const csv = 'Date,Description,Amount,Balance\n28/11/2026,"MYPOS SETTLEMENT, 27 NOV",1234.50,5000\n29/11/2026,ESB Networks,-227.00,4773\n';
    const a = parseStatement(csv), b = parseStatement(csv);
    expect(a).toEqual([
      { externalId: a[0].externalId, date: "2026-11-28", amountCents: 123450, description: "MYPOS SETTLEMENT, 27 NOV" },
      { externalId: a[1].externalId, date: "2026-11-29", amountCents: -22700, description: "ESB Networks" },
    ]);
    expect(b.map((x) => x.externalId)).toEqual(a.map((x) => x.externalId));
  });
  it("reads money in / out columns and European numbers", () => {
    expect(parseStatement("Booking date;Details;Money in;Money out\n2026-11-28;Lodgement;1.234,56;\n2026-11-29;Rent;;2.000,00\n").map((l) => l.amountCents)).toEqual([123456, -200000]);
  });
  it("reads an ISO 20022 camt.053 statement (Alunafi and most EU banks)", () => {
    const xml = `<?xml version="1.0"?><Document><BkToCstmrStmt><Stmt><Ntry><Amt Ccy="EUR">512.30</Amt><CdtDbtInd>CRDT</CdtDbtInd><BookgDt><Dt>2026-11-28</Dt></BookgDt><AcctSvcrRef>A1</AcctSvcrRef><NtryDtls><TxDtls><RmtInf><Ustrd>Card payout</Ustrd></RmtInf></TxDtls></NtryDtls></Ntry><Ntry><Amt Ccy="EUR">80.00</Amt><CdtDbtInd>DBIT</CdtDbtInd><BookgDt><Dt>2026-11-29</Dt></BookgDt><AcctSvcrRef>A2</AcctSvcrRef></Ntry></Stmt></BkToCstmrStmt></Document>`;
    expect(parseStatement(xml)).toEqual([{ externalId: "id:A1", date: "2026-11-28", amountCents: 51230, description: "Card payout" }, { externalId: "id:A2", date: "2026-11-29", amountCents: -8000, description: "" }]);
  });
});

describe("reconciliation", () => {
  const line = (amountCents: number, date = "2026-11-28") => ({ externalId: "x", date, amountCents, description: "" });
  it("matches a short payout to the day's card takings, and a bill exactly", () => {
    const cands = [
      { kind: "payout" as const, ref: "2026-11-27", amountCents: 50000, date: "2026-11-27", label: "Card takings 27 Nov" },
      { kind: "bill" as const, ref: "b1", amountCents: -22700, date: "2026-11-20", label: "ESB" },
    ];
    expect(suggestMatch(line(49100), cands)?.ref).toBe("2026-11-27");
    expect(suggestMatch(line(-22700, "2026-11-29"), cands)?.ref).toBe("b1");
    expect(suggestMatch(line(40000), cands)).toBeNull();
    expect(suggestMatch(line(49100, "2026-11-26"), cands)).toBeNull(); // a payout can't land before the takings
  });
  it("books payouts with the fee, and categorised spend with VAT taken out", () => {
    const p = bankLineJournal("1021", { id: "l1", date: "2026-11-28", amountCents: 49100, description: "" }, { kind: "payout", clearing: "1000", expectedCents: 50000 });
    expect(p.lines).toEqual([{ account: "1021", amount: 49100 }, { account: "6100", amount: 900 }, { account: "1000", amount: -50000 }]);
    const c = bankLineJournal("1022", { id: "l2", date: "2026-11-29", amountCents: -22700, description: "ESB" }, { kind: "categorise", account: "6400", vatRate: 13.5 });
    expect(c.lines).toEqual([{ account: "1022", amount: -22700 }, { account: "1300", amount: 2700 }, { account: "6400", amount: 20000 }]);
    expect(ruleFor("ESB NETWORKS DD", [{ contains: "esb", account: "6400", vatRate: 13.5 }])?.account).toBe("6400");
  });
});

describe("invoices, journals, payroll and reports", () => {
  it("books an invoice, opening balances and a pay run; everything still balances", () => {
    const inv = invoiceJournal("i1", "INV-001", "2026-11-10", "Byrne wedding", [{ description: "Balance: 120 guests", netCents: 500000, vatRate: 9 }, { description: "Bar tab", netCents: 100000, vatRate: 23 }]);
    expect(inv.lines).toEqual([{ account: "1130", amount: 668000 }, { account: "4020", amount: -600000 }, { account: "2000", amount: -68000 }]);
    const open = manualJournal("o1", "2026-11-01", "Opening balances", [{ account: "1020", amount: 1000000 }, { account: "3000", amount: -1000000 }], { opening: true });
    expect(() => manualJournal("j1", "2026-11-02", "x", [{ account: "1020", amount: 100 }, { account: "6900", amount: -100 }])).toThrow(/Bank accounts/);
    const run = { id: "r1", periodEnd: "2026-11-30", payDate: "2026-11-30", grossCents: 1000000, tipsCents: 50000, employerPrsiCents: 111500, payeCents: 150000, uscCents: 30000, employeePrsiCents: 42000, otherDeductionsCents: 0, netCents: 778000 };
    expect(() => checkPayrollRun({ ...run, netCents: 1 })).toThrow(/doesn't equal/);
    const pr = payrollRunJournal(run);
    expect(pr.lines.find((l) => l.account === "2310")!.amount).toBe(-(150000 + 30000 + 42000 + 111500));
    const js = [open, inv, pr];
    const tb = trialBalanceRows(js);
    expect(tb.debit).toBe(tb.credit);
    const bs = balanceSheet(js);
    expect(bs.capitalCents).toBe(1000000);
    expect(bs.profitToDate).toBe(profitAndLoss(js).profit);
    expect(accountLedger(js, "1130", "2026-11-05")).toMatchObject({ opening: 0, closing: 668000 });
    expect(aged([{ name: "Byrne wedding", date: "2026-09-01", outstandingCents: 668000 }, { name: "Paid", date: "2026-11-01", outstandingCents: 0 }], "2026-11-29")).toMatchObject({ total: 668000, buckets: { d90: 668000 } });
  });
});

import { cashForecast, creditNoteJournal, depreciationJournals } from "./ledger";
describe("credit notes, assets, cash", () => {
  it("reverses an invoice, writes off equipment monthly, forecasts cash", () => {
    const c = creditNoteJournal("c1", "CN-0001", "2026-11-20", "Byrne", [{ description: "Room not used", netCents: 10000, vatRate: 9 }]);
    expect(c.lines).toEqual([{ account: "1130", amount: -10900 }, { account: "4020", amount: 10000 }, { account: "2000", amount: 900 }]);
    const d = depreciationJournals("a1", "Coffee machine", 1000000, "2026-01-15", 36, "2026-01-01", "2026-12-31");
    expect(d).toHaveLength(11); // Jan purchase: Feb–Dec month ends
    expect(d[0]).toMatchObject({ date: "2026-02-28" });
    expect(depreciationJournals("a1", "x", 1000, "2026-01-15", 3, "2026-01-01", "2026-12-31").map((j) => j.lines[0].amount)).toEqual([333, 333, 334]);
    expect(cashForecast(500000, [{ date: "2026-12-05", cents: 100000 }], [{ date: "2026-12-01", cents: 300000 }, { date: "2027-02-01", cents: 999 }], "2026-11-29")).toMatchObject({ endCents: 300000 });
  });
});

import { classifyPurchase } from "./ledger";
describe("business purchases at other venues", () => {
  it("books meals, drinks and rooms at full cost (no VAT back in Ireland), other costs with VAT", () => {
    expect(classifyPurchase([
      { name: "Fish & chips", grossCents: 1500, vatCents: 124, vatRate: 9, station: "kitchen" },
      { name: "Pint", grossCents: 620, vatCents: 116, vatRate: 23, station: "bar" },
      { name: "Room 12", grossCents: 12000, vatCents: 991, vatRate: 9, station: null, kind: "room" },
      { name: "Gift voucher", grossCents: 5000, vatCents: 935, vatRate: 23, station: null },
    ])).toEqual([
      { account: "6750", netCents: 2120, vatCents: 0 },
      { account: "6760", netCents: 12000, vatCents: 0 },
      { account: "6900", netCents: 4065, vatCents: 935 },
    ]);
  });
});
