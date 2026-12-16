import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { pool } from "./index";
import * as M from "./marketing";
import { seed } from "./seed";
import { resetDatabase } from "./setup";
import { staffByEmail, venueBySlug, type Staff, type Venue } from "./services";

process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? "postgres://round:round@localhost:5432/round_test";
let venue: Venue, staff: Staff;
beforeAll(async () => {
  await seed(await resetDatabase());
  venue = await venueBySlug("drumhierny");
  staff = (await staffByEmail("staff@mjoconnors.example"))!;
});
afterAll(() => pool().end());

describe("marketing hub", () => {
  it("starts from the default plan and saves budget and splits, logging each change", async () => {
    expect((await M.marketingPlan(venue)).budgetCents).toBe(500000);
    await M.savePlan(venue, staff, { budgetCents: 600000 });
    await expect(M.savePlan(venue, staff, { goals: { midweek: 30, spa: 20, weddings: 25, cafe: 10, events: 10, testing: 5 } })).rejects.toThrow(/weddings/);
    const h = await M.marketingHub(venue);
    expect(h.plan.budgetCents).toBe(600000);
    expect(Object.values(h.byChannel).reduce((t, v) => t + v, 0)).toBe(600000);
    expect(h.log[0].text).toMatch(/€5,000 → €6,000/);
  });

  it("records weekly spend, works out ROAS and rebalances towards the best channel", async () => {
    await expect(M.recordSpend(venue, staff, { weekStart: "2026-12-08", channel: "google", spendCents: 1, revenueCents: 1 })).rejects.toThrow(/Monday/);
    await M.recordSpend(venue, staff, { weekStart: "2026-12-07", channel: "google", spendCents: 100000, revenueCents: 600000 });
    await M.recordSpend(venue, staff, { weekStart: "2026-12-07", channel: "meta", spendCents: 100000, revenueCents: 200000 });
    const r = await M.marketingResults(venue);
    expect(r.byChannel.google.week.roas).toBe(6);
    expect(r.week.roas).toBe(4);
    expect(await M.weeklyRebalance(venue, null)).toMatchObject({ moved: 10 });
    expect((await M.marketingPlan(venue)).channels).toMatchObject({ google: 42, meta: 17 });
  });

  it("adds partners with unique codes and moves them through stages", async () => {
    const a = await M.addPartner(venue, staff, { name: "Carrick Golf Club", type: "golf" });
    const b = await M.addPartner(venue, staff, { name: "Carrick Golf Club", type: "golf" });
    expect([a.code, b.code]).toEqual(["CARRICKG1", "CARRICKG2"]);
    await M.setPartnerStage(venue, staff, a.id, "visited");
    await expect(M.setPartnerStage(venue, staff, a.id, "won")).rejects.toThrow(/stage/);
    expect((await M.marketingHub(venue)).partners.find((p) => p.id === a.id)?.stage).toBe("visited");
  });
});
