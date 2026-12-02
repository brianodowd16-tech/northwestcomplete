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
});
