import { describe, expect, it } from "vitest";
import { drawSpin, SPIN_AVERAGE, SPIN_PRIZES } from "./spin";

describe("daily spin", () => {
  it("always wins and lands the reels on the prize", () => {
    expect(drawSpin(0)).toEqual({ points: 5, reels: ["🍀", "🍀", "🍀"] });
    expect(drawSpin(0.999).points).toBe(100);
    expect(drawSpin(0.5).points).toBe(10);
    expect(() => drawSpin(1)).toThrow();
  });
  it("hits each prize in proportion to its weight", () => {
    const counts = new Map<number, number>();
    for (let i = 0; i < 10_000; i++) { const p = drawSpin(i / 10_000).points; counts.set(p, (counts.get(p) ?? 0) + 1); }
    for (const p of SPIN_PRIZES) expect(counts.get(p.points)).toBe(p.weight * 100);
    expect(SPIN_AVERAGE).toBeCloseTo(14.25);
  });
  it("never puts a drink on the reels", () => {
    expect(SPIN_PRIZES.map((p) => p.symbol).join("")).not.toMatch(/[🍺🍻🍷🍸🍹🥃🍾🥂🍶]/u);
  });
});
