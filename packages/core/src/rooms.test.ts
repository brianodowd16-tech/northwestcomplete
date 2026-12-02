import { describe, expect, it } from "vitest";
import { autoAssign, checkInWarning, nextRoomStatus, nightlyOccupancy, roomTask, sameGuest, tableState } from "./rooms";

const room = (o: Partial<Parameters<typeof roomTask>[0]> = {}) => ({ id: "r", name: "Oak", area: "Woods", credits: 10, status: "dirty" as const, occupied: false, ...o });
const day = (o: Partial<Parameters<typeof roomTask>[1]> = {}) => ({ arriving: false, departing: false, stayingOver: false, ...o });

describe("housekeeping", () => {
  it("works out what each room needs today, most urgent first", () => {
    expect(roomTask(room({ status: "clean" }), day({ departing: true, arriving: true }))).toMatchObject({ kind: "departure", priority: 0, credits: 10 });
    expect(roomTask(room({ status: "inspected", occupied: true }), day({ stayingOver: true }))).toBeNull();
    expect(roomTask(room({ status: "dirty", occupied: true }), day({ stayingOver: true }))).toMatchObject({ kind: "stayover", credits: 5 });
    expect(roomTask(room({ status: "clean" }), day({ arriving: true }))).toMatchObject({ kind: "inspect" });
    expect(roomTask(room({ status: "out_of_order" }), day({ departing: true }))).toBeNull();
  });
  it("shares the work evenly, most urgent first", () => {
    const t = (id: string, area: string, credits = 10, priority = 1) => ({ roomId: id, area, credits, priority });
    const r = autoAssign([t("1", "Woods"), t("2", "Woods"), t("3", "Lake"), t("4", "Lake"), t("5", "Woods", 5, 3)], ["ana", "ben"]);
    expect(Object.values(r.load).sort()).toEqual([20, 25]);
    expect(r.tasks.map((x) => x.roomId).slice(0, 4).sort()).toEqual(["1", "2", "3", "4"]); // urgent rooms before the stayover
    const lone = autoAssign([t("a", "Lake", 10), t("b", "Lake", 2)], ["ana", "ben"]);
    expect(lone.tasks.find((x) => x.roomId === "b")!.assignedTo).toBe("ben"); // balance beats area when the gap is big
    expect(() => autoAssign([t("1", "Woods")], [])).toThrow(/Nobody/);
  });
  it("moves room status in order", () => {
    expect(nextRoomStatus("dirty", "start")).toBe("cleaning");
    expect(nextRoomStatus("cleaning", "finish")).toBe("clean");
    expect(nextRoomStatus("clean", "pass")).toBe("inspected");
    expect(nextRoomStatus("clean", "fail")).toBe("dirty");
    expect(() => nextRoomStatus("dirty", "pass")).toThrow();
    expect(nextRoomStatus("inspected", "checkout")).toBe("dirty");
    expect(checkInWarning("inspected")).toBeNull();
    expect(checkInWarning("dirty")).toMatch(/isn't clean/);
  });
});

describe("floor plan", () => {
  it("reads each table's state from tabs, orders and dockets", () => {
    const now = new Date("2026-12-05T20:00:00Z"), ago = (m: number) => new Date(now.getTime() - m * 60_000);
    expect(tableState({ openTab: false, lastOrderAt: null, kitchen: null }, now)).toBe("free");
    expect(tableState({ openTab: true, lastOrderAt: null, kitchen: null }, now)).toBe("seated");
    expect(tableState({ openTab: false, lastOrderAt: ago(10), kitchen: "in_progress" }, now)).toBe("ordered");
    expect(tableState({ openTab: false, lastOrderAt: ago(40), kitchen: "new" }, now)).toBe("waiting");
    expect(tableState({ openTab: false, lastOrderAt: ago(40), kitchen: "ready" }, now)).toBe("food_ready");
    expect(tableState({ openTab: false, lastOrderAt: ago(200), kitchen: "done" }, now)).toBe("free");
  });
});

describe("PMS and spa", () => {
  it("matches spa bookings to stays by surname and initial", () => {
    expect(sameGuest("M. Murphy", "Mary Murphy")).toBe(true);
    expect(sameGuest("Murphy", "Seán Murphy")).toBe(true);
    expect(sameGuest("M. Murphy", "Seán Murphy")).toBe(false);
    expect(sameGuest("O'Neill", "Ciara O'Neill")).toBe(true);
    expect(sameGuest("Kelly", "Kelly Byrne")).toBe(false);
  });
  it("counts rooms sold per night", () => {
    const o = nightlyOccupancy([{ arrival: "2026-12-01", departure: "2026-12-03" }, { arrival: "2026-12-02", departure: "2026-12-03" }], "2026-12-01", 3);
    expect(o.map((x) => x.rooms)).toEqual([1, 2, 0]);
  });
});
