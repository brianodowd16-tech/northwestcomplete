import { describe, expect, it } from "vitest";
import { addMonths, certStatus, checkChecklist, checkRegister, CHECKLISTS, COURSES, dueToday, fireAction, parseTemp, registerAlerts, registerDue, safetyAlerts, scoreQuiz, tempOk } from "./safety";

describe("food safety", () => {
  it("grades temperatures against FSAI limits", () => {
    expect(tempOk("fridge", 50)).toBe(true);
    expect(tempOk("fridge", 51)).toBe(false);
    expect(tempOk("freezer", -200)).toBe(true);
    expect(tempOk("freezer", -150)).toBe(false);
    expect(tempOk("cook", 749)).toBe(false);
    expect(tempOk("hot_hold", 630)).toBe(true);
    expect(parseTemp("3,5")).toBe(35);
    expect(() => parseTemp("hot")).toThrow();
  });
  it("needs an action when a checklist isn't fully ticked", () => {
    expect(checkChecklist("closing", [...CHECKLISTS.closing], null).ok).toBe(true);
    expect(() => checkChecklist("closing", [], "")).toThrow(/Say what you did/);
    expect(checkChecklist("closing", [], "Bins full, collection booked").missed).toHaveLength(CHECKLISTS.closing.length);
  });
  it("works out what's still due", () => {
    const pts = [{ id: "f1", name: "Bar fridge", kind: "fridge" as const }, { id: "c1", name: "Probe", kind: "cook" as const }];
    const due = dueToday(pts, [{ pointId: "f1", checklist: null }, { pointId: null, checklist: "opening" }]);
    expect(due.map((d) => d.label)).toEqual(["Closing checks", "Fire safety walk", "Bar fridge"]);
    expect(due[2].left).toBe(1);
    expect(safetyAlerts("mj", { missed: [], outOfRange: 0 }, { expired: 0, expiring: 2 })).toEqual([]);
    expect(safetyAlerts("mj", { missed: ["Bar fridge"], outOfRange: 1 }, { expired: 1, expiring: 0 })).toHaveLength(3);
  });
});

describe("training", () => {
  it("scores quizzes with an 80% pass mark", () => {
    const right: number[] = COURSES.allergens.quiz.map((q) => q.answer);
    expect(scoreQuiz("allergens", right)).toMatchObject({ score: 100, passed: true });
    const oneWrong = [...right]; oneWrong[0] = (oneWrong[0] + 1) % 3;
    expect(scoreQuiz("allergens", oneWrong)).toMatchObject({ score: 75, passed: false, wrong: [0] });
    expect(() => scoreQuiz("allergens", [0])).toThrow();
  });
  it("tracks expiry", () => {
    expect(addMonths("2026-01-31", 24)).toBe("2028-01-31");
    expect(addMonths("2027-01-31", 1)).toBe("2027-02-28");
    expect(certStatus("2026-12-15", "2026-11-30")).toBe("expiring");
    expect(certStatus("2026-11-29", "2026-11-30")).toBe("expired");
    expect(certStatus("2027-06-01", "2026-11-30")).toBe("valid");
    expect(certStatus(null, "2026-11-30", false)).toBe("missing");
  });
});

describe("fire and health and safety", () => {
  it("has full courses with valid answers, renewed yearly", () => {
    for (const k of ["health_safety", "fire_safety"] as const) {
      expect(COURSES[k].renewMonths).toBe(12);
      for (const q of COURSES[k].quiz) expect(q.answer).toBeLessThan(q.options.length);
      expect(scoreQuiz(k, COURSES[k].quiz.map((q) => q.answer)).passed).toBe(true);
    }
  });
  it("needs an action for a failed test and a time for a drill", () => {
    expect(() => checkRegister("nope", { ok: true })).toThrow(/Choose/);
    expect(() => checkRegister("alarm_test", { ok: false })).toThrow(/say what was done/);
    expect(checkRegister("alarm_test", { ok: false, action: "Engineer called" })).toBe("alarm_test");
    expect(() => checkRegister("drill", { ok: true })).toThrow(/evacuation/);
    expect(checkRegister("drill", { ok: true, seconds: 150 })).toBe("drill");
  });
  it("works out what's due, overdue and soon, and alerts only on lapsed checks", () => {
    const due = registerDue({ alarm_test: "2026-11-20", drill: "2026-11-01", extinguisher_service: "2026-01-01" }, "2026-12-02");
    const by = Object.fromEntries(due.map((d) => [d.kind, d]));
    expect(by.alarm_test).toMatchObject({ dueOn: "2026-11-27", overdue: true });
    expect(by.drill).toMatchObject({ dueOn: "2027-05-03", overdue: false, dueSoon: false });
    expect(by.extinguisher_service).toMatchObject({ dueOn: "2027-01-02", overdue: false });
    expect(by.first_aid_kit).toMatchObject({ last: null, dueOn: "2026-12-02", overdue: false, dueSoon: true });
    const a = registerAlerts("mj", due);
    expect(a).toHaveLength(1);
    expect(a[0].title).toMatch(/1 fire or safety check is overdue/);
    expect(fireAction("Front car park")[3]).toMatch(/Front car park/);
  });
});
