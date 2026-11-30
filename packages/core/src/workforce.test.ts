import { describe, expect, it } from "vitest";
import { attendance, breakOk, canTake, checkAdjust, labourPct, paidMinutes } from "./workforce";

const at = (h: number, m = 0) => new Date(Date.UTC(2026, 11, 5, h, m));

describe("workforce", () => {
  it("matches clock-ins to the rota", () => {
    const rota = [
      { id: "r1", staffId: "a", startsAt: at(17), endsAt: at(23) },
      { id: "r2", staffId: "b", startsAt: at(17), endsAt: at(23) },
      { id: "r3", staffId: "c", startsAt: at(18), endsAt: at(22) },
    ];
    const worked = [
      { id: "w1", staffId: "a", clockIn: at(17, 2), clockOut: at(23, 40), breakMinutes: 30 },
      { id: "w2", staffId: "b", clockIn: at(17, 20), clockOut: at(22), breakMinutes: 30 },
      { id: "w3", staffId: "d", clockIn: at(19), clockOut: null, breakMinutes: 0 },
    ];
    const rows = attendance(rota, worked, at(23, 59));
    expect(rows.find((r) => r.rotaId === "r1")).toMatchObject({ status: ["on_time"], overMin: 40 });
    expect(rows.find((r) => r.rotaId === "r2")).toMatchObject({ status: ["late", "left_early"], lateMin: 20, earlyMin: 60 });
    expect(rows.find((r) => r.rotaId === "r3")!.status).toEqual(["no_show"]);
    expect(rows.find((r) => r.workedId === "w3")!.status).toEqual(["unrostered"]);
    expect(attendance(rota, [], at(16)).every((r) => r.status[0] === "not_yet")).toBe(true);
  });
  it("checks statutory breaks and paid time", () => {
    expect(breakOk(at(17), at(22), 0)).toMatchObject({ need: 15, ok: false });
    expect(breakOk(at(17), at(23, 45), 30)).toMatchObject({ need: 30, ok: true }); // 6h15 worked
    expect(breakOk(at(17), at(23, 45), 15)).toMatchObject({ need: 30, ok: false });
    expect(breakOk(at(17), at(21), 0).ok).toBe(true);
    expect(paidMinutes(at(17), at(23), 30)).toBe(330);
  });
  it("labour %, taking shifts and timesheet edits", () => {
    expect(labourPct(28_000, 100_000)).toBe(28);
    expect(labourPct(100, 0)).toBeNull();
    const s = { startsAt: at(17), endsAt: at(23), date: "2026-12-05" };
    expect(canTake(s, [{ startsAt: at(12), endsAt: at(18) }], []).ok).toBe(false);
    expect(canTake(s, [], ["2026-12-05"]).ok).toBe(false);
    expect(canTake(s, [{ startsAt: at(9), endsAt: at(15) }], []).ok).toBe(true);
    expect(() => checkAdjust(at(17), at(23), 30, "")).toThrow(/why/);
    expect(() => checkAdjust(at(23), at(17), 0, "x")).toThrow();
  });
});
