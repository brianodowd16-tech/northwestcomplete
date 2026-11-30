import { describe, expect, it } from "vitest";
import { ALL_FEATURES, FEATURE_GROUPS, featureOn } from "./features";

describe("features", () => {
  it("list every feature in exactly one Settings group", () => {
    expect(FEATURE_GROUPS.flatMap(([, fs]) => fs).sort()).toEqual([...ALL_FEATURES].sort());
  });
  it("treat a venue that never chose as having everything", () => {
    expect(featureOn(null, "maintenance")).toBe(true);
    expect(featureOn(["books"], "maintenance")).toBe(false);
  });
});
