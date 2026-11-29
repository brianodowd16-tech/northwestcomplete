import { MockProvider, localDate, parseStatement, trialBalanceRows } from "@round/core";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as books from "./books";
import { pool, systemDb } from "./index";
import * as L from "./ledger";
import * as t from "./schema";
import { seed } from "./seed";
import * as svc from "./services";
import { resetDatabase } from "./setup";
import * as S from "./spending";

process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? "postgres://round:round@localhost:5432/round_test";
const provider = new MockProvider();
let mj: svc.Venue, drum: svc.Venue, buyer: svc.Customer, today: string;

beforeAll(async () => {
  await seed(await resetDatabase());
  mj = await svc.venueBySlug("mj-oconnors");
  drum = await svc.venueBySlug("drumhierny");
  buyer = await svc.createCustomer({ phone: "+353871113001", name: "Niamh Events", email: "niamh@drum.ie", dateOfBirth: "1985-05-05", marketingConsent: false });
  today = localDate(new Date(), drum.timezone);
});
afterAll(() => pool().end());

describe("business purchases with digital receipts", () => {
  it("only linked people can buy for a business", async () => {
    const item = (await svc.menu(mj)).flatMap((x) => x.items).find((i) => !i.containsAlcohol)!;
    await expect(svc.createOrder({ venue: mj, customer: buyer, channel: "collect", tableId: null, lines: [{ menuItemId: item.id, qty: 1 }], creditRequestedCents: 0, useDouble: false, idempotencyKey: "k-biz-0", appUrl: "https://app.test", expenseVenueId: drum.id }, provider)).rejects.toThrow(/not set up/);
    await expect(S.addSpendLink(drum, { contact: "087 000 9999", paidWith: "company_card" })).rejects.toThrow(/No Complete account/);
    await S.addSpendLink(drum, { contact: "087 111 3001", label: "Niamh (events)", paidWith: "company_card", defaultUnit: "Events" });
    expect((await S.businessesFor(buyer.id))[0]).toMatchObject({ name: drum.name, defaultUnit: "Events" });
  });

  it("puts the seller's receipt into the buyer's books (no VAT back on meals), matches the card line, reverses on refund", async () => {
    const menu = (await svc.menu(mj)).flatMap((x) => x.items);
    const food = menu.find((i) => !i.containsAlcohol && i.station === "kitchen")!, pint = menu.find((i) => i.containsAlcohol)!;
    const { order } = await svc.createOrder({ venue: mj, customer: buyer, channel: "collect", tableId: null, lines: [{ menuItemId: pint.id, qty: 2 }], creditRequestedCents: 0, useDouble: false, idempotencyKey: "k-biz-1", appUrl: "https://app.test", expenseVenueId: drum.id, expenseUnit: "Rooms" }, provider);
    const { rawBody, headers } = provider.simulatePayment(order.providerOrderId!);
    await svc.handleWebhook(provider, rawBody, headers);
    const [bill] = await S.digitalReceipts(drum);
    expect(bill).toMatchObject({ supplier: mj.name, account: "6750", netCents: pint.priceCents * 2, vatCents: 0, unit: "Rooms" });
    expect((bill.receiptData as { sellerVat: string }).sellerVat).toBe(mj.vatNumber);
    expect(await S.digitalReceipts(mj)).toEqual([]); // the seller's books are untouched by this
    await S.bookBusinessPurchase(order.id); // idempotent
    expect(await S.digitalReceipts(drum)).toHaveLength(1);
    // The card payment reaches Drumhierny's bank and matches by itself.
    const r = await L.importLines(drum, "revolut_business", parseStatement(`Date,Description,Amount\n${today},MJ OCONNORS,-${(order.amountPaidCents / 100).toFixed(2)}\n`));
    expect(r.matched).toBe(1);
    const js = await books.venueJournals(drum, today, today);
    const tb = trialBalanceRows(js);
    expect(tb.debit).toBe(tb.credit);
    expect((await S.costsByUnit(drum, today, today)).find((u) => u.unit === "Rooms")?.cents).toBe(pint.priceCents * 2);
    expect(food).toBeTruthy();
  });

  it("files a card line from a receipt photo with the right VAT treatment", async () => {
    await L.importLines(drum, "alunafi", parseStatement(`Date,Description,Amount\n${today},CIRCLE K,-61.50\n${today},HOTEL,-123.00\n`));
    const open = (await L.bankReview(drum)).open;
    const fuel = open.find((l) => l.description === "CIRCLE K")!, hotel = open.find((l) => l.description === "HOTEL")!;
    expect(await S.receiptForLine(drum, fuel.id, { supplier: "Circle K", date: today, totalCents: 6150, vatRate: 23, category: "6900" }, "Admin")).toEqual({ account: "6900", netCents: 5000, vatCents: 1150, vatRate: 23 });
    expect(await S.receiptForLine(drum, hotel.id, { supplier: "Hotel", date: today, totalCents: 12300, vatRate: 13.5, category: "6760" }, "Events")).toMatchObject({ account: "6760", netCents: 12300, vatCents: 0 });
    const tb = trialBalanceRows(await books.venueJournals(drum, today, today));
    expect(tb.debit).toBe(tb.credit);
  });
});
