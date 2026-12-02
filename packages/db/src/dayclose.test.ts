import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addTeamMember } from "./admin";
import * as D from "./dayclose";
import { pool, systemDb } from "./index";
import * as t from "./schema";
import { seed } from "./seed";
import * as svc from "./services";
import { resetDatabase } from "./setup";
import * as till from "./till";

process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? "postgres://round:round@localhost:5432/round_test";
let mj: svc.Venue, boss: svc.Staff, bar: svc.Staff, ids: Record<string, string>;
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Dublin" }).format(new Date());

beforeAll(async () => {
  await seed(await resetDatabase());
  mj = await svc.venueBySlug("mj-oconnors");
  boss = (await svc.staffByEmail("staff@mjoconnors.example"))!;
  const { staffId } = await addTeamMember(mj, boss, { name: "Ciara Bar", email: "ciara@mj.ie", role: "staff" });
  [bar] = await systemDb().select().from(t.staffUser).where(eq(t.staffUser.id, staffId));
  ids = Object.fromEntries((await svc.menu(mj)).flatMap((c) => c.items).map((i) => [i.name, i.id]));
});
afterAll(() => pool().end());

describe("day close", () => {
  it("counts drawers, blocks until everything is checked, then closes with the lodgement", async () => {
    expect(boss.role).toBe("admin");
    const date = today();
    await till.ringUpSale(mj, bar, { key: "dayclose-1", lines: [{ menuItemId: ids["Pint of stout"], qty: 2 }], method: "cash", tenderedCents: 2000 }); // €12.40 cash
    await till.ringUpSale(mj, bar, { key: "dayclose-2", lines: [{ menuItemId: ids["Pint of stout"], qty: 1 }], method: "card" }); // €6.20 card
    let v = await D.dayCloseView(mj, date);
    expect(v.checks.filter((c) => c.status === "block").map((c) => c.key)).toEqual(["cash", "card"]);
    await expect(D.closeDay(mj, bar, date, { nextFloatCents: 0 })).rejects.toThrow(/Only a manager/);
    await expect(D.countDrawer(mj, bar, date, { drawer: "Bar", floatCents: 10_000, denoms: { "5000": 2 }, paidOutCents: 300 })).rejects.toThrow(/what the paid-out was for/);
    // €100 float + €12.40 cash − €3 paid out = €109.40 expected; count €109.40 by note and coin
    await D.countDrawer(mj, bar, date, { drawer: "Bar", floatCents: 10_000, denoms: { "5000": 2, "500": 1, "200": 2, "20": 2 }, paidOutCents: 300, paidOutNote: "Milk" });
    await D.countDrawer(mj, bar, date, { drawer: "Bar", floatCents: 10_000, denoms: { "5000": 2, "500": 1, "200": 2, "20": 2 }, paidOutCents: 300, paidOutNote: "Milk" }); // recount replaces
    v = await D.dayCloseView(mj, date);
    expect(v.drawers).toHaveLength(1);
    expect(v.expectedCashCents).toBe(10_940);
    expect(v.checks.find((c) => c.key === "cash")!.status).toBe("ok");
    await expect(D.closeDay(mj, boss, date, { nextFloatCents: 10_000, bagRef: "B1" })).rejects.toThrow(/card terminal/);
    await expect(D.closeDay(mj, boss, date, { terminalCents: 1_000, nextFloatCents: 10_000, bagRef: "B1" })).rejects.toThrow(/give a reason/);
    await expect(D.closeDay(mj, boss, date, { terminalCents: 620, nextFloatCents: 10_000 })).rejects.toThrow(/bag or slip/);
    const c = await D.closeDay(mj, boss, date, { terminalCents: 620, nextFloatCents: 10_000, bagRef: "B1" });
    expect(c).toMatchObject({ lodgementCents: 940, cashVarianceCents: 0, cardVarianceCents: 0, status: "closed" });
    await expect(D.countDrawer(mj, bar, date, { drawer: "Bar", floatCents: 0, countedCents: 1 })).rejects.toThrow(/closed/);
    await expect(D.closeDay(mj, boss, date, { terminalCents: 620, nextFloatCents: 0, bagRef: "B1" })).rejects.toThrow(/already closed/);
    expect((await D.groupClose(mj, date)).find((u) => u.id === mj.id)).toMatchObject({ closed: true, lodgementCents: 940 });
    expect((await D.closeHistory(mj, 3))[0]).toMatchObject({ date, close: { status: "closed" } });
  });

  it("reopens with a reason, and the record shows the bank lodgement once it lands", async () => {
    const date = today();
    await expect(D.reopenDay(mj, boss, date, "x")).rejects.toThrow(/why/);
    await D.reopenDay(mj, boss, date, "Recount the bar drawer");
    expect((await D.dayCloseView(mj, date)).closed).toBe(false);
    await D.closeDay(mj, boss, date, { terminalCents: 620, nextFloatCents: 10_000, bagRef: "B2" });
    const [acct] = await systemDb().insert(t.bankAccount).values({ tenantId: mj.tenantId, venueId: mj.id, kind: "other", name: "Current" } as typeof t.bankAccount.$inferInsert).returning();
    await systemDb().insert(t.bankLine).values({ tenantId: mj.tenantId, venueId: mj.id, bankAccountId: acct.id, externalId: "l1", date, amountCents: 940, description: "LODGEMENT B2" });
    expect((await D.dayCloseView(mj, date)).banked).toMatchObject({ date, amountCents: 940 });
  });

  it("tags sales by drawer and staff, tracks safe drops and refunds, and checks each drawer", async () => {
    const d = "2026-01-15"; // a past day (today is closed above), sales are dated below
    await D.setDrawers(mj, boss, ["Bar", "Restaurant"]);
    await expect(D.setDrawers(mj, bar, ["X"])).rejects.toThrow(/manager/);
    mj = await svc.venueBySlug("mj-oconnors");
    expect(mj.drawers).toEqual(["Bar", "Restaurant"]);
    await D.reopenDay(mj, boss, today(), "Add the restaurant drawer");
    await expect(till.ringUpSale(mj, bar, { key: "dayclose-3", lines: [{ menuItemId: ids["Pint of stout"], qty: 1 }], method: "cash", tenderedCents: 1000, drawer: "Cellar" })).rejects.toThrow(/Bar, Restaurant/);
    const s1 = await till.ringUpSale(mj, bar, { key: "dayclose-4", lines: [{ menuItemId: ids["Pint of stout"], qty: 1 }], method: "cash", tenderedCents: 1000, drawer: "restaurant" });
    expect(s1.order).toMatchObject({ drawer: "Restaurant", staffId: bar.id });
    const s2 = await till.ringUpSale(mj, boss, { key: "dayclose-5", lines: [{ menuItemId: ids["Pint of stout"], qty: 1 }], method: "cash", tenderedCents: 1000, drawer: "Restaurant" });
    await till.refundTillSale(mj, boss, s2.order.id, "Restaurant");
    await expect(D.recordCashEvent(mj, bar, { drawer: "Bar", kind: "paid_out", cents: 500 })).rejects.toThrow(/what the paid-out was for/);
    await D.recordCashEvent(mj, bar, { drawer: "Bar", kind: "drop", cents: 5_000, note: "Bag 7" });
    const v = await D.dayCloseView(mj, today());
    const barLine = v.lines.find((l) => l.drawer === "Bar")!, rest = v.lines.find((l) => l.drawer === "Restaurant")!;
    expect(barLine).toMatchObject({ dropsCents: 5_000, expectedCents: 10_940 - 5_000, countedCents: 10_940, varianceCents: 5_000 });
    expect(rest).toMatchObject({ salesCents: 1_240, refundsCents: 620, expectedCents: 620, countedCents: null });
    expect(v.checks.find((c) => c.key === "cash")).toMatchObject({ status: "block", detail: expect.stringContaining("Restaurant not counted") });
    expect(v.people.find((p) => p.name === "Ciara Bar")).toMatchObject({ cashCents: 1_240 + 620, dropsCents: 5_000 });
    expect(v.people.find((p) => p.name !== "Ciara Bar")).toMatchObject({ cashCents: 620, refundCents: 620 });
    // recount the bar after the drop, count the restaurant, and the lodgement includes the safe drop
    await D.recordCashEvent(mj, bar, { drawer: "Bar", kind: "paid_out", cents: 300, note: "Milk" }); // recorded live now
    await D.countDrawer(mj, bar, today(), { drawer: "Bar", floatCents: 10_000, countedCents: 5_940 });
    await D.countDrawer(mj, bar, today(), { drawer: "Restaurant", floatCents: 0, countedCents: 620 });
    const c = await D.closeDay(mj, boss, today(), { terminalCents: 620, nextFloatCents: 10_000, bagRef: "B3" });
    expect(c.lodgementCents).toBe(5_940 + 620 + 5_000 - 10_000);
    void d;
  });
});
