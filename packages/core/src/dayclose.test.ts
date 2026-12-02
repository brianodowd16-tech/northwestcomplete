import { describe, expect, it } from "vitest";
import { assertCanClose, closeAlerts, closeChecks, countCash, expectedCash, lodgement, lodgementMatch, type CloseFacts } from "./dayclose";

const base = (): CloseFacts => ({
  cash: { floatCents: 15_000, salesCents: 42_050, refundsCents: 1_000, paidOutCents: 2_000, countedCents: 54_050, drawers: 2 },
  card: { completeCents: 81_000, terminalCents: 81_000, fromReport: false },
  app: { orders: 12, paidCents: 30_000, tipsCents: 1_200, providerCheck: "match" },
  room: { cents: 4_500, orders: 2, pms: "posted" },
  openTabs: 0, stuckPayments: 0, reasons: {},
});

describe("day close", () => {
  it("counts cash by note and coin", () => {
    expect(countCash({ "5000": 2, "2000": 3, "100": 4, "5": 1 })).toBe(16_405);
    expect(() => countCash({ "2000": -1 })).toThrow();
    expect(() => countCash({ "50": 1.5 })).toThrow();
  });
  it("expects floats plus cash sales less refunds and paid-outs", () => {
    expect(expectedCash(base().cash)).toBe(54_050);
  });
  it("passes a clean day and blocks open tabs, uncounted cash and unexplained variances", () => {
    expect(closeChecks(base()).every((c) => c.status === "ok")).toBe(true);
    expect(() => assertCanClose(closeChecks(base()))).not.toThrow();
    const f = base(); f.openTabs = 1; f.cash.countedCents -= 500; f.card.terminalCents = null;
    const c = closeChecks(f);
    expect(c.filter((x) => x.status === "block").map((x) => x.key)).toEqual(["tabs", "cash", "card"]);
    expect(() => assertCanClose(c)).toThrow(/open tabs.*cash drawers.*card terminal/);
    f.openTabs = 0; f.card.terminalCents = 81_000; f.reasons.cash = "€5 given as change twice, CCTV checked";
    expect(closeChecks(f).find((x) => x.key === "cash")!.status).toBe("warn");
    expect(() => assertCanClose(closeChecks(f))).not.toThrow();
  });
  it("tolerates small differences and flags PMS failures and provider mismatches as warnings", () => {
    const f = base(); f.cash.countedCents += 150; f.card.terminalCents = 80_900; f.room.pms = "failed"; f.app.providerCheck = "mismatch";
    const c = closeChecks(f);
    expect(c.find((x) => x.key === "cash")!.status).toBe("ok");
    expect(c.find((x) => x.key === "card")!.status).toBe("ok");
    expect(c.filter((x) => x.status === "warn").map((x) => x.key)).toEqual(["app", "room"]);
  });
  it("works out the lodgement and finds it in the bank", () => {
    expect(lodgement(54_050, 15_000)).toBe(39_050);
    expect(() => lodgement(10_000, 15_000)).toThrow();
    const lines = [{ date: "2026-12-01", amountCents: 39_050 }, { date: "2026-12-03", amountCents: 39_050 }, { date: "2026-12-20", amountCents: 39_050 }];
    expect(lodgementMatch("2026-12-02", 39_050, lines)).toEqual({ date: "2026-12-03", amountCents: 39_050 });
    expect(lodgementMatch("2026-12-02", 1, lines)).toBeNull();
  });
  it("alerts at midday if yesterday wasn't closed", () => {
    expect(closeAlerts("mj", { date: "2026-12-01", hadSales: true, closed: false }, 13)).toHaveLength(1);
    expect(closeAlerts("mj", { date: "2026-12-01", hadSales: true, closed: false }, 9)).toEqual([]);
    expect(closeAlerts("mj", { date: "2026-12-01", hadSales: false, closed: false }, 13)).toEqual([]);
  });
});
