import { MockProvider, balanceSheet, localDate, parseStatement, profitAndLoss, trialBalanceRows } from "@round/core";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as books from "./books";
import { pool, systemDb } from "./index";
import * as L from "./ledger";
import * as t from "./schema";
import { seed } from "./seed";
import * as svc from "./services";
import { resetDatabase } from "./setup";

process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? "postgres://round:round@localhost:5432/round_test";
const provider = new MockProvider();
let mj: svc.Venue, staff: svc.Staff, today: string, yday: string;

beforeAll(async () => {
  await seed(await resetDatabase());
  mj = await svc.venueBySlug("mj-oconnors");
  staff = (await svc.staffByEmail("staff@mjoconnors.example"))!;
  today = localDate(new Date(), mj.timezone);
  yday = localDate(new Date(Date.now() - 86_400_000), mj.timezone);
});
afterAll(() => pool().end());

describe("banks and reconciliation", () => {
  it("matches a myPOS payout, a bill and a transfer between accounts automatically; files the rest by rule", async () => {
    // Yesterday's myPOS card takings
    const g = await svc.createCustomer({ phone: "+353871114001", name: "Bank Test", email: "bt@x.ie", dateOfBirth: "1980-01-01", marketingConsent: false });
    const item = (await svc.menu(mj)).flatMap((x) => x.items).find((i) => !i.containsAlcohol)!;
    const { order } = await svc.createOrder({ venue: mj, customer: g, channel: "collect", tableId: null, lines: [{ menuItemId: item.id, qty: 4 }], creditRequestedCents: 0, useDouble: false, idempotencyKey: "k-bank-1", appUrl: "https://app.test" }, provider);
    const { rawBody, headers } = provider.simulatePayment(order.providerOrderId!);
    await svc.handleWebhook(provider, rawBody, headers);
    await systemDb().update(t.orders).set({ provider: "mypos", paidAt: new Date(Date.now() - 86_400_000) }).where(eq(t.orders.id, order.id));
    const takings = order.amountPaidCents;
    const bill = await books.addBill(staff, mj, { date: yday, supplier: "ESB", account: "6400", net: 20000, vatRate: 13.5, paid: false });

    const mypos = parseStatement(`Date,Description,Amount\n${today},Settlement,${((takings - Math.floor(takings * 0.01)) / 100).toFixed(2)}\n${today},Transfer to Revolut,-500.00\n`);
    const r1 = await L.importLines(mj, "mypos", mypos);
    expect(r1).toEqual({ added: 2, matched: 1 });
    const revolut = parseStatement(`Date,Description,Amount\n${today},ESB NETWORKS DD,-227.00\n${today},Transfer from myPOS,500.00\n${today},Bord Gais 1234,-50.00\n`);
    const r2 = await L.importLines(mj, "revolut_business", revolut);
    expect(r2.added).toBe(3);
    expect((await L.importLines(mj, "revolut_business", revolut)).added).toBe(0); // same statement twice adds nothing

    const review = await L.bankReview(mj);
    expect(review.open.map((l) => l.description)).toEqual(["Bord Gais 1234"]);
    const [paidBill] = await systemDb().select().from(t.booksBill).where(eq(t.booksBill.id, bill.id));
    expect(paidBill.paidLineId).not.toBeNull();

    await L.categorise(mj, review.open[0].id, "6400", 13.5, true);
    const rules = await systemDb().select().from(t.bankRule);
    expect(rules[0]).toMatchObject({ contains: "Bord Gais", account: "6400" });

    const js = await books.venueJournals(mj, yday, today);
    const tb = trialBalanceRows(js);
    expect(tb.debit).toBe(tb.credit);
    const fee = js.flatMap((j) => j.lines).filter((l) => l.account === "6100").reduce((s, l) => s + l.amount, 0);
    expect(fee).toBe(Math.floor(takings * 0.01));
    expect(balanceSheet(js).profitToDate).toBe(profitAndLoss(js).profit);
  });

  it("undoes a reconciliation", async () => {
    const line = (await L.bankReview(mj)).done.find((l) => l.description === "ESB NETWORKS DD")!;
    await L.unreconcile(mj, line.id);
    expect((await L.bankReview(mj)).open.some((l) => l.id === line.id)).toBe(true);
    const bill = (await systemDb().select().from(t.booksBill))[0];
    expect(bill.paidAt).toBeNull();
  });
});

describe("invoices, journals, pay runs and the lock date", () => {
  it("invoices a wedding balance and matches the payment", async () => {
    const inv = await L.createInvoice(staff, mj, { customer: "Byrne wedding", email: "byrne@x.ie", date: today, lines: [{ description: "Balance, 120 guests", netCents: 500000, vatRate: 9 }] });
    expect(inv).toMatchObject({ number: "INV-0001", totalCents: 545000, status: "sent" });
    await L.importLines(mj, "alunafi", parseStatement(`<Document><Ntry><Amt Ccy="EUR">5450.00</Amt><CdtDbtInd>CRDT</CdtDbtInd><BookgDt><Dt>${today}</Dt></BookgDt><AcctSvcrRef>AL1</AcctSvcrRef><Ustrd>BYRNE INV-0001</Ustrd></Ntry></Document>`));
    expect((await L.invoices(mj))[0].status).toBe("paid");
  });

  it("takes a pay run that adds up, replaces the clock-in estimate, and matches wages and Revenue", async () => {
    await expect(L.addPayrollRun(staff, mj, { provider: "brightpay", periodStart: yday, periodEnd: today, payDate: today, grossCents: 100000, tipsCents: 0, employerPrsiCents: 11150, payeCents: 10000, uscCents: 2000, employeePrsiCents: 4200, otherDeductionsCents: 0, netCents: 1 })).rejects.toThrow(/doesn't equal/);
    await L.addPayrollRun(staff, mj, { provider: "brightpay", periodStart: yday, periodEnd: today, payDate: today, grossCents: 100000, tipsCents: 0, employerPrsiCents: 11150, payeCents: 10000, uscCents: 2000, employeePrsiCents: 4200, otherDeductionsCents: 0, netCents: 83800 });
    await L.importLines(mj, "other", parseStatement(`Date,Description,Amount\n${today},Wages,-838.00\n${today},Revenue ROS,-273.50\n`));
    const js = await books.venueJournals(mj, yday, today);
    expect(js.some((j) => j.source === "wages")).toBe(false);
    expect(js.filter((j) => j.source === "bank" && j.lines.some((l) => l.account === "2310" || l.account === "2300"))).toHaveLength(2);
  });

  it("opening balances balance, and a locked period can't change", async () => {
    await expect(L.addJournal(staff, mj, { date: yday, memo: "x", lines: [{ account: "1020", amount: 100 }, { account: "3000", amount: -90 }], opening: true })).rejects.toThrow(/out by/);
    await L.addJournal(staff, mj, { date: yday, memo: "Opening balances", lines: [{ account: "1020", amount: 1000000 }, { account: "3000", amount: -1000000 }], opening: true });
    await L.setLockDate(mj, today);
    await expect(books.addBill(staff, mj, { date: today, supplier: "Late bill", account: "6900", net: 100, vatRate: 23, paid: true })).rejects.toThrow(/locked/);
    await L.setLockDate(mj, null);
  });
});
