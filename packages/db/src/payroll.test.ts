import { MockProvider, localDate, trialBalanceRows } from "@round/core";
import { eq } from "drizzle-orm";
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as books from "./books";
import { pool, systemDb } from "./index";
import * as L from "./ledger";
import * as P from "./payroll";
import * as t from "./schema";
import { seed } from "./seed";
import * as svc from "./services";
import { resetDatabase } from "./setup";

process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? "postgres://round:round@localhost:5432/round_test";
const KEY = randomBytes(32).toString("base64");
const provider = new MockProvider();
let mj: svc.Venue, boss: svc.Staff, today: string;

beforeAll(async () => {
  await seed(await resetDatabase());
  mj = await svc.venueBySlug("mj-oconnors");
  boss = (await svc.staffByEmail("staff@mjoconnors.example"))!;
  today = localDate(new Date(), mj.timezone);
});
afterAll(() => pool().end());

describe("Complete payroll", () => {
  it("drafts a week from clock-ins, approves it, emails payslips, books it, and makes the bank and Revenue files", async () => {
    const emps = await P.employees(mj);
    const me = emps[0];
    await expect(P.saveEmployeePay(mj, me.id, { frequency: "weekly", rpn: {}, iban: "IE29AIBK93115212345679" }, KEY)).rejects.toThrow(/IBAN/);
    await P.saveEmployeePay(mj, me.id, { frequency: "weekly", rpn: {}, iban: "IE29 AIBK 9311 5212 3456 78", employmentId: "1" }, KEY);
    const start = new Date(Date.now() - 2 * 86_400_000);
    await systemDb().update(t.staffUser).set({ hourlyRateCents: 1500 }).where(eq(t.staffUser.id, me.id)).catch(() => {});
    await systemDb().insert(t.staffShift).values({ tenantId: mj.tenantId, venueId: mj.id, staffId: me.id, clockIn: start, clockOut: new Date(start.getTime() + 8 * 3_600_000), hourlyRateCents: 1500 });
    const from = localDate(new Date(Date.now() - 6 * 86_400_000), mj.timezone);
    const run = await P.draftPayRun(boss, mj, { frequency: "weekly", periodStart: from, periodEnd: today, payDate: today });
    expect(run).toMatchObject({ status: "draft", grossCents: 12000, provider: "complete" });
    expect((await books.venueJournals(mj, from, today)).some((j) => j.source === "payroll")).toBe(false); // drafts aren't in the books
    await expect(P.approvePayRun(boss, mj, run.id)).rejects.toThrow(/check one draft/);
    expect((await P.checkPayRun(mj, run.id, { payeCents: run.payeCents + 500, uscCents: run.uscCents, employeePrsiCents: run.employeePrsiCents, employerPrsiCents: run.employerPrsiCents, netCents: run.netCents })).ok).toBe(false);
    expect((await P.checkPayRun(mj, run.id, { payeCents: run.payeCents + 50, uscCents: run.uscCents, employeePrsiCents: run.employeePrsiCents, employerPrsiCents: run.employerPrsiCents, netCents: run.netCents - 50 })).ok).toBe(true);
    await P.approvePayRun(boss, mj, run.id);
    const js = await books.venueJournals(mj, from, today);
    expect(js.some((j) => j.source === "payroll")).toBe(true);
    const tb = trialBalanceRows(js);
    expect(tb.debit).toBe(tb.credit);
    const sepa = await P.payRunSepa(mj, run.id, "IE29AIBK93115212345678", KEY);
    expect(sepa).toContain("<IBAN>IE29AIBK93115212345678</IBAN>");
    expect(await P.revenueSubmissionCsv(mj, run.id)).toContain("Employment ID,Name");
    const mail = await systemDb().select().from(t.emailOutbox);
    expect(mail.some((m) => m.subject.startsWith("Your payslip"))).toBe(true);
    await expect(P.draftPayRun(boss, mj, { frequency: "weekly", periodStart: from, periodEnd: today, payDate: today })).rejects.toThrow(/already paid/);
  });
});

describe("Xero-style features", () => {
  it("quotes become invoices, credit notes reduce what's owed, invoices are paid online", async () => {
    const q = await L.createInvoice(boss, mj, { kind: "quote", customer: "Kelly 40th", email: "k@x.ie", date: today, lines: [{ description: "Party, 30 people", netCents: 90000, vatRate: 9 }] });
    expect(q.number).toBe("QU-0001");
    expect((await books.venueJournals(mj, today, today)).some((j) => j.ref === q.id)).toBe(false);
    const inv = await L.acceptQuote(boss, mj, q.id, "https://app.test");
    expect(inv.number).toMatch(/^INV-/);
    await L.createInvoice(boss, mj, { kind: "credit", customer: "Kelly 40th", date: today, lines: [{ description: "Two no-shows", netCents: 6000, vatRate: 9 }] });
    const c = (await L.contacts(mj)).find((x) => x.name === "Kelly 40th")!;
    expect(c.owesYou).toBe(98100 - 6540);
    const pay = await L.payInvoiceOnline(inv.payToken!, provider, "https://app.test");
    const [o] = await systemDb().select().from(t.orders).where(eq(t.orders.id, pay.orderId));
    const { rawBody, headers } = provider.simulatePayment(o.providerOrderId!);
    await svc.handleWebhook(provider, rawBody, headers);
    expect((await L.invoices(mj)).find((i) => i.id === inv.id)!.status).toBe("paid");
    const js = await books.venueJournals(mj, today, today);
    expect(js.find((j) => j.source === "invoice_paid")?.lines).toEqual([{ account: "1000", amount: 98100 }, { account: "1130", amount: -98100 }]);
    expect(js.some((j) => j.source === "sale" && j.ref === o.id)).toBe(false);
  });

  it("repeats invoices and sends reminders once per step", async () => {
    const old = localDate(new Date(Date.now() - 40 * 86_400_000), mj.timezone);
    await L.createInvoice(boss, mj, { customer: "Corporate account", email: "acc@x.ie", date: old, dueDays: 14, repeatMonths: 1, lines: [{ description: "Monthly lunches", netCents: 50000, vatRate: 9 }] });
    const r1 = await L.invoiceAutomation(mj, "https://app.test");
    expect(r1.made).toBeGreaterThanOrEqual(1);
    expect(r1.reminded).toBeGreaterThanOrEqual(1);
    const r2 = await L.invoiceAutomation(mj, "https://app.test");
    expect(r2).toEqual({ made: 0, reminded: 0 });
  });

  it("writes off equipment and books staff expense claims", async () => {
    await books.addBill(boss, mj, { date: localDate(new Date(Date.now() - 70 * 86_400_000), mj.timezone), supplier: "Coffee machine", account: "1400", net: 360000, vatRate: 23, paid: false, lifeMonths: 36 });
    await books.addBill(boss, mj, { date: today, supplier: "Staff: taxi for supplies", account: "6900", net: 2000, vatRate: 0, paid: false, claimStaffId: boss.id });
    const js = await books.venueJournals(mj, localDate(new Date(Date.now() - 90 * 86_400_000), mj.timezone), today);
    expect(js.filter((j) => j.source === "depreciation").length).toBeGreaterThanOrEqual(1);
    expect(js.find((j) => j.source === "expense_claim")?.lines.find((l) => l.account === "2330")?.amount).toBe(-2000);
    await L.setBudget(mj, "6400", 50000);
    expect((await L.budgets(mj))[0]).toMatchObject({ account: "6400", monthlyCents: 50000 });
    expect((await L.departments(mj, today, today)).map((d) => d.dept)).toEqual(["bar", "kitchen", "other"]);
  });
});
