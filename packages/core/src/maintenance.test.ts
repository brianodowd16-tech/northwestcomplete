import { describe, expect, it } from "vitest";
import { fixAlerts, fixStats, locationCode, nextAfter, nextDue, parsePhoto, shouldCreate, type TaskFacts } from "./maintenance";

const now = new Date("2026-11-30T12:00:00Z");
const task = (o: Partial<TaskFacts>): TaskFacts => ({ id: "x", locationId: "l1", location: "Gents", priority: "normal", status: "open", createdAt: now, doneAt: null, dueOn: null, planId: null, ...o });

describe("maintenance", () => {
  it("schedules planned jobs", () => {
    expect(nextAfter("2026-11-30", "week")).toBe("2026-12-07");
    expect(nextAfter("2026-11-30", "quarter")).toBe("2027-02-28");
    expect(nextDue("2026-12-01", "year", null)).toBe("2026-12-01");
    expect(nextDue("2026-01-01", "month", "2026-11-01")).toBe("2026-12-01");
    expect(shouldCreate("2026-12-07", "2026-11-30")).toBe(true);
    expect(shouldCreate("2026-12-08", "2026-11-30")).toBe(false);
  });
  it("tracks repeat faults and time to fix", () => {
    const h = 3_600_000;
    const tasks = [
      task({ status: "done", createdAt: new Date(now.getTime() - 10 * h), doneAt: new Date(now.getTime() - 4 * h) }),
      task({ status: "done", createdAt: new Date(now.getTime() - 5 * h), doneAt: now }),
      task({ priority: "urgent", createdAt: new Date(now.getTime() - 30 * h) }),
      task({ location: "Cellar", locationId: "l2", planId: "p", dueOn: "2026-11-20" }),
    ];
    const s = fixStats(tasks, "2026-11-30", now);
    expect(s).toMatchObject({ open: 2, urgent: 1, overdue: 1, avgHoursToFix: 5.5, repeat: [{ location: "Gents", count: 3 }] });
    expect(fixAlerts("mj", tasks, "2026-11-30", now).map((a) => a.key)).toEqual(["fix:urgent", "fix:overdue"]);
  });
  it("checks photos and codes", () => {
    expect(parsePhoto(null)).toBeNull();
    expect(parsePhoto("data:image/jpeg;base64,AAAA")!.mime).toBe("image/jpeg");
    expect(() => parsePhoto("data:text/html;base64,AAAA")).toThrow();
    expect(locationCode()).toMatch(/^[a-z2-9]{6}$/);
  });
});
