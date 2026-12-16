import { describe, expect, it } from "vitest";
import { allocate, checkSplit, commission, DEFAULT_CHANNEL_SPLIT, DEFAULT_GOAL_SPLIT, GOAL_CAPS, GOALS, CHANNELS, partnerCode, rebalance, roas, type AdChannel, type Goal } from "./marketing";

const goals = Object.keys(GOALS) as Goal[], channels = Object.keys(CHANNELS) as AdChannel[];

describe("marketing hub", () => {
  it("accepts the default splits and refuses bad ones", () => {
    expect(checkSplit(DEFAULT_CHANNEL_SPLIT, channels)).toEqual(DEFAULT_CHANNEL_SPLIT);
    expect(checkSplit(DEFAULT_GOAL_SPLIT, goals, GOAL_CAPS)).toEqual(DEFAULT_GOAL_SPLIT);
    expect(() => checkSplit({ ...DEFAULT_GOAL_SPLIT, weddings: 25, testing: 0, cafe: 10 }, goals, GOAL_CAPS)).toThrow(/weddings can't be more than 20%/);
    expect(() => checkSplit({ ...DEFAULT_CHANNEL_SPLIT, google: 30 }, channels)).toThrow(/98%/);
    expect(() => checkSplit({ ...DEFAULT_CHANNEL_SPLIT, radio: 0 }, channels)).toThrow(/Unknown/);
    expect(() => checkSplit({ ...DEFAULT_CHANNEL_SPLIT, google: 31.5, meta: 27.5 }, channels)).toThrow(/whole/);
  });

  it("allocates the whole budget to the cent", () => {
    const a = allocate(500001, DEFAULT_CHANNEL_SPLIT);
    expect(Object.values(a).reduce((t, v) => t + v, 0)).toBe(500001);
    expect(a.google).toBe(160000);
  });

  it("works out ROAS", () => {
    expect(roas(10000, 45000)).toBe(4.5);
    expect(roas(0, 45000)).toBeNull();
  });

  it("moves at most 10 points towards the clearly better channel", () => {
    const r = rebalance(DEFAULT_CHANNEL_SPLIT, { google: 6, meta: 2, tiktok: 4 });
    expect(r).toMatchObject({ moved: 10, from: "meta", to: "google" });
    expect(r.split).toMatchObject({ google: 42, meta: 17 });
    expect(Object.values(r.split).reduce((t, v) => t + v, 0)).toBe(100);
    expect(rebalance(DEFAULT_CHANNEL_SPLIT, { google: 3, meta: 2.9 }).moved).toBe(0);
    expect(rebalance(DEFAULT_CHANNEL_SPLIT, { google: 3 }).reason).toMatch(/Not enough/);
    expect(rebalance({ ...DEFAULT_CHANNEL_SPLIT, pinterest: 4, google: 35 }, { google: 5, pinterest: 1 }).split).toMatchObject({ pinterest: 0, google: 39 });
  });

  it("makes partner codes and commission", () => {
    expect(partnerCode("Carrick Golf Club", [])).toBe("CARRICKG1");
    expect(partnerCode("Carrick Golf Club", ["CARRICKG1"])).toBe("CARRICKG2");
    expect(commission(1000000, true)).toBe(150000);
    expect(commission(12345, false)).toBe(1235);
  });
});
