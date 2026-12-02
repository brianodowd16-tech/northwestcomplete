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

import { cleanDrawers, drawerLines, pickDrawer } from "./dayclose";
describe("drawers", () => {
  it("picks and cleans drawer names", () => {
    expect(pickDrawer(" bar ", ["Bar", "Reception"])).toBe("Bar");
    expect(() => pickDrawer("Safe", ["Bar"])).toThrow(/Bar/);
    expect(cleanDrawers(["Bar", " bar", "Reception", ""])).toEqual(["Bar", "Reception"]);
    expect(() => cleanDrawers([" "])).toThrow();
  });
  it("works out each drawer's expected cash and variance, and flags the one that's out", () => {
    const lines = drawerLines({
      drawers: ["Bar", "Reception"],
      sales: [{ drawer: "Bar", cents: 30_000 }, { drawer: "Reception", cents: 5_000 }, { drawer: null, cents: 1_000 }],
      refunds: [{ drawer: "Bar", cents: 500 }],
      events: [{ drawer: "Bar", kind: "drop", cents: 20_000 }, { drawer: "Bar", kind: "paid_out", cents: 300 }, { drawer: "Reception", kind: "pay_in", cents: 2_000 }],
      counts: [{ drawer: "Bar", floatCents: 15_000, countedCents: 24_200 }, { drawer: "Reception", floatCents: 10_000, countedCents: 17_000 }],
    });
    expect(lines.map((l) => [l.drawer, l.expectedCents, l.varianceCents])).toEqual([["Bar", 24_200, 0], ["Reception", 17_000, 0], ["Not tagged", 1_000, null]]);
    const f = base();
    f.cash.lines = lines;
    expect(closeChecks(f).find((c) => c.key === "cash")).toMatchObject({ status: "block", detail: expect.stringContaining("Not tagged not counted") });
    f.cash.lines = lines.slice(0, 2).map((l, i) => (i ? { ...l, countedCents: 16_000, varianceCents: -1_000 } : l));
    expect(closeChecks(f).find((c) => c.key === "cash")!.detail).toMatch(/Reception short €10.00: give a reason/);
    f.reasons.cash = "Change given wrong, logged";
    expect(closeChecks(f).find((c) => c.key === "cash")!.status).toBe("warn");
  });
  it("puts untagged sales on the only drawer", () => {
    const l = drawerLines({ drawers: ["Bar"], sales: [{ drawer: null, cents: 900 }], refunds: [], events: [], counts: [{ drawer: "Bar", floatCents: 0, countedCents: 900 }] });
    expect(l).toEqual([expect.objectContaining({ drawer: "Bar", expectedCents: 900, varianceCents: 0 })]);
  });
  it("needs a count for a drawer that only had a safe drop", () => {
    const f = base();
    f.cash.lines = drawerLines({ drawers: ["Bar", "Spa"], sales: [], refunds: [], events: [{ drawer: "Spa", kind: "drop", cents: 2_000 }], counts: [] });
    expect(closeChecks(f).find((c) => c.key === "cash")).toMatchObject({ status: "block", detail: expect.stringContaining("Spa not counted") });
  });
});
