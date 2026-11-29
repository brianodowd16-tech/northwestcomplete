import { MockProvider, balanceSheet, localDate, profitAndLoss, vatPeriod } from "@round/core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as books from "./books";
import { pool } from "./index";
import * as inv from "./inventory";
import { seed } from "./seed";
import * as svc from "./services";
import { resetDatabase } from "./setup";

process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? "postgres://round:round@localhost:5432/round_test";
const provider = new MockProvider();
let mj: svc.Venue, staff: svc.Staff, today: string;

beforeAll(async () => {
  await seed(await resetDatabase(), { stock: true });
  mj = await svc.venueBySlug("mj-oconnors");
  staff = (await svc.staffByEmail("staff@mjoconnors.example"))!;
  today = localDate(new Date(), mj.timezone);
});
afterAll(() => pool().end());

describe("Complete Books from real activity", () => {
  it("builds balanced books from a sale, a delivery and a bill, with VAT3 figures", async () => {
    const g = await svc.createCustomer({ phone: "+353871115001", name: "Book Keeper", email: "b@x.ie", dateOfBirth: "1980-01-01", marketingConsent: false });
    const item = (await svc.menu(mj)).flatMap((x) => x.items).find((i) => !i.containsAlcohol)!;
    const { order } = await svc.createOrder({ venue: mj, customer: g, channel: "collect", tableId: null, lines: [{ menuItemId: item.id, qty: 2 }], creditRequestedCents: 0, useDouble: false, idempotencyKey: "k-books-1", appUrl: "https://app.test" }, provider);
    const { rawBody, headers } = provider.simulatePayment(order.providerOrderId!);
    await svc.handleWebhook(provider, rawBody, headers);
    const stockItem = (await inv.stockLevels(mj)).items[0];
    await inv.recordDelivery(mj, staff, { reference: "INV-1", vatCents: 2300, lines: [{ stockItemId: stockItem.id, packs: 1, packCostCents: 10000 }] });
    await books.addBill(staff, mj, { date: today, supplier: "ESB", account: "6400", net: 20000, vatRate: 13.5, paid: false });
    await expect(books.addBill(staff, mj, { date: today, supplier: "Xtra", account: "1000", net: 100, vatRate: 23, paid: false })).rejects.toThrow(/what the bill is for/);

    const js = await books.venueJournals(mj, today, today);
    expect(js.map((j) => j.source)).toEqual(expect.arrayContaining(["sale", "delivery", "bill"]));
    for (const j of js) expect(j.lines.reduce((s, l) => s + l.amount, 0)).toBe(0);
    const pl = profitAndLoss(js);
    expect(pl.income).toBe(order.grossCents - order.vat9Cents - order.vat23Cents);
    expect(balanceSheet(js).equity).toBe(pl.profit);

    const r = await books.vatReturn(mj, today);
    expect(r.figures.T2).toBe(Math.round((2300 + 2700) / 100));
    await books.fileVatReturn(staff, mj, today);
    await expect(books.addBill(staff, mj, { date: today, supplier: "Late", account: "6900", net: 100, vatRate: 23, paid: true })).rejects.toThrow(/is filed/);
    expect((await books.vatReturn(mj, today)).filed).not.toBeNull();
    expect(vatPeriod(today).key).toMatch(/^\d{4}-\d{2}$/);
  });
});
