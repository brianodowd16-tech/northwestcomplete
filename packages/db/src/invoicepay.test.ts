import { MockProvider } from "@round/core";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { pool, systemDb } from "./index";
import * as m from "./membership";
import * as t from "./schema";
import { seed } from "./seed";
import * as svc from "./services";
import { resetDatabase } from "./setup";

process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? "postgres://round:round@localhost:5432/round_test";
const complete = new MockProvider();
let invId: string;

beforeAll(async () => {
  await seed(await resetDatabase());
  const v = await svc.venueBySlug("mj-oconnors");
  const [inv] = await systemDb().insert(t.billingInvoice).values({ tenantId: v.tenantId, venueId: v.id, period: "2026-11", number: "CMP-TEST-1", statement: {}, totalCents: 24477 }).returning();
  invId = inv.id;
});
afterAll(() => pool().end());

describe("paying Complete's invoice by card", () => {
  it("starts one payment for the invoice total, reused on retry", async () => {
    const a = await m.startInvoicePayment(invId, complete, "https://app.test", `/pay/invoice/${invId}?s=x`);
    const b = await m.startInvoicePayment(invId, complete, "https://app.test", `/pay/invoice/${invId}?s=x`);
    expect(a.payment.amountCents).toBe(24477);
    expect(b.payment.id).toBe(a.payment.id);
  });
  it("settles once and marks the invoice paid; then refuses another payment", async () => {
    const [p] = await systemDb().select().from(t.invoicePayment).where(eq(t.invoicePayment.invoiceId, invId));
    expect(await m.settleInvoicePayment(p.id)).toBe(true);
    expect(await m.settleInvoicePayment(p.id)).toBe(false);
    expect((await m.invoiceToPay(invId))?.status).toBe("paid");
    await expect(m.startInvoicePayment(invId, complete, "https://app.test", "/x?s=x")).rejects.toThrow(/already paid/);
  });
});
