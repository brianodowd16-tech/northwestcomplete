import { describe, expect, it } from "vitest";
import { balanceSheet, billJournals, journalCsv, payoutJournal, profitAndLoss, saleJournal, stockJournal, vat3, vatOnNet, vatPeriod, wagesJournal, type Journal } from "./books";

const order = { id: "o1", number: 12, provider: "mypos", creditUsedCents: 200, walletCents: 300, tipCents: 100,
  // fish & chips €15.00 (9%: VAT 124), two pints €12.40 (23%: VAT 232)
  lines: [{ grossCents: 1500, vatCents: 124, vatRate: 9 }, { grossCents: 1240, vatCents: 232, vatRate: 23 }], amountPaidCents: 2740 - 200 - 300 + 100 };

describe("Complete Books", () => {
  it("books a paid bill: sales net by rate, VAT, tips, card, points, credit", () => {
    const j = saleJournal(order, "2026-11-28");
    expect(Object.fromEntries(j.lines.map((l) => [l.account, l.amount]))).toEqual({ "1000": 2340, "1100": 300, "4900": 200, "4000": -1376, "4010": -1008, "2000": -356, "2100": -100 });
    expect(saleJournal({ ...order, provider: "cash" }, "2026-11-28").lines[0].account).toBe("1010");
    expect(saleJournal(order, "2026-11-29", -1).lines.find((l) => l.account === "2000")!.amount).toBe(356);
  });

  it("refuses an unbalanced bill", () => {
    expect(() => saleJournal({ ...order, amountPaidCents: 1 }, "2026-11-28")).toThrow(/out by/);
  });

  it("stock, bills, wages and payouts all balance; P&L, balance sheet and VAT3 add up", () => {
    const js: Journal[] = [
      saleJournal(order, "2026-11-28"),
      stockJournal({ id: "d1", kind: "delivery", costCents: 10000, vatCents: 2300 }, "2026-11-27")!,
      stockJournal({ id: "s1", kind: "sale", costCents: -600 }, "2026-11-28")!,
      stockJournal({ id: "w1", kind: "waste", costCents: -150 }, "2026-11-28")!,
      ...billJournals({ id: "b1", supplier: "ESB", account: "6400", netCents: 20000, vatCents: vatOnNet(20000, 13.5), paidAt: "2026-11-29" }, "2026-11-20"),
      wagesJournal("w-nov", "2026-11-30", 50000, 100)!,
      payoutJournal("p1", "2026-11-30", 2340, 2300),
    ];
    const pl = profitAndLoss(js);
    expect([pl.income, pl.costOfSales, pl.overheads]).toEqual([2384 - 200, 750, 20000 + 50000 + 40]);
    expect(pl.profit).toBe(2184 - 750 - 70040);
    const bs = balanceSheet(js);
    expect(bs.equity).toBe(pl.profit); // what's owned less owed = profit to date
    expect(vat3(js)).toEqual({ T1: 4, T2: Math.round((2300 + 2700) / 100), T3: 0, T4: 46 });
    expect(journalCsv(js).split("\r\n")[1]).toBe('2026-11-28,sale,o1,"Order #12",1000,"Card payments in transit",23.40,');
  });

  it("knows Irish two-monthly VAT periods", () => {
    expect(vatPeriod("2026-11-28")).toMatchObject({ key: "2026-11", from: "2026-11-01", to: "2026-12-31", dueBy: "2027-01-23" });
    expect(vatPeriod("2026-02-14")).toMatchObject({ from: "2026-01-01", to: "2026-02-28", dueBy: "2026-03-23" });
  });
});
