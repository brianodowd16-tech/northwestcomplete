import { describe, expect, it } from "vitest";
import { contractText, eachDay, holidayEarned, leaveDays, onboardingSteps } from "./people";

const terms = { employer: "MJ O'Connor's", employerAddress: "Main St, Ballyhaunis", employee: "Aoife Brennan", jobTitle: "Bar staff", startDate: "2026-12-01", endDate: null, hourlyRateCents: 1450, weeklyHours: 30, probationMonths: 6, sundayPremium: "time and a third" };

describe("people", () => {
  it("writes the statement of terms with the five core terms", () => {
    const t = contractText(terms);
    for (const s of ["MJ O'Connor's, Main St", "Aoife Brennan", "permanent", "€14.50 an hour", "30 hours a week"]) expect(t).toContain(s);
    expect(() => contractText({ ...terms, probationMonths: 9 })).toThrow(/6 months/);
    expect(() => contractText({ ...terms, weeklyHours: 60 })).toThrow();
  });
  it("counts leave days and earned holidays", () => {
    expect(leaveDays("2026-12-24", "2026-12-27")).toBe(4);
    expect(() => leaveDays("2026-12-27", "2026-12-24")).toThrow();
    expect(eachDay("2026-12-31", "2027-01-02")).toEqual(["2026-12-31", "2027-01-01", "2027-01-02"]);
    expect(holidayEarned(100 * 60, 4)).toBe(8); // 8% of 100 hours
    expect(holidayEarned(2000 * 60, 52)).toBe(153.8); // capped at 4 weeks of ~38.5h
  });
  it("lists what a new starter still has to do", () => {
    const s = onboardingSteps({ contractSigned: true, rightToWork: false, mustReadLeft: 0, coursesLeft: 2, payrollReady: false });
    expect(s.filter((x) => !x.done).map((x) => x.key)).toEqual(["rtw", "training", "payroll"]);
  });
});
