import { COURSES, CHECKLISTS } from "@round/core";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { pool, systemDb } from "./index";
import * as s from "./safety";
import * as t from "./schema";
import { seed } from "./seed";
import * as svc from "./services";
import { resetDatabase } from "./setup";

process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? "postgres://round:round@localhost:5432/round_test";
let mj: svc.Venue, staff: svc.Staff;

beforeAll(async () => {
  await seed(await resetDatabase());
  mj = await svc.venueBySlug("mj-oconnors");
  [staff] = await systemDb().select().from(t.staffUser).where(eq(t.staffUser.venueId, mj.id)).limit(1);
});
afterAll(() => pool().end());

describe("food safety logs", () => {
  it("logs temperatures, insisting on an action when out of range", async () => {
    const [fridge] = await s.addPoint(mj, "Bar fridge 1", "fridge");
    expect((await s.safetyDay(mj)).due.map((d) => d.label)).toContain("Bar fridge 1");
    expect((await s.logTemp(mj, staff, { pointId: fridge.id, temp: "3.5" })).ok).toBe(true);
    await expect(s.logTemp(mj, staff, { pointId: fridge.id, temp: "9" })).rejects.toThrow(/out of range/);
    expect((await s.logTemp(mj, staff, { pointId: fridge.id, temp: "9", action: "Moved stock to cellar fridge, engineer called" })).ok).toBe(false);
    const day = await s.safetyDay(mj);
    expect(day.due.find((d) => d.pointId === fridge.id)).toBeUndefined();
  });

  it("records checklists and exports the record", async () => {
    await expect(s.logChecklist(mj, staff, { checklist: "opening", ticked: [] })).rejects.toThrow(/Say what you did/);
    await s.logChecklist(mj, staff, { checklist: "opening", ticked: [...CHECKLISTS.opening] });
    const day = await s.safetyDay(mj);
    expect(day.due.map((d) => d.label)).toEqual(["Closing checks", "Fire safety walk"]);
    const csv = await s.safetyCsv(mj, day.date, day.date);
    expect(csv).toContain("Bar fridge 1");
    expect(csv).toContain("engineer called");
    expect((await s.safetyHistory(mj, 3)).days[0].outOfRange).toBe(1);
  });
});

describe("training", () => {
  it("records a pass with its expiry, not a fail", async () => {
    const wrong = COURSES.food_safety.quiz.map((q) => (q.answer + 1) % q.options.length);
    expect((await s.completeCourse(mj, staff, "food_safety", wrong)).record).toBeNull();
    const r = await s.completeCourse(mj, staff, "food_safety", COURSES.food_safety.quiz.map((q) => q.answer));
    expect(r.passed).toBe(true);
    expect(r.record?.expiresOn).toBeTruthy();
    await s.addExternalCert(mj, staff, { staffId: staff.id, course: "First aid", passedOn: "2023-01-01", expiresOn: "2026-01-01" });
    const m = await s.trainingMatrix(mj);
    const me = m.rows.find((x) => x.id === staff.id)!;
    expect(me.courses.food_safety.status).toBe("valid");
    expect(me.courses.allergens.status).toBe("missing");
    expect(me.other[0]).toMatchObject({ course: "First aid", status: "expired" });
    expect(m.expired).toBe(1);
  });

  it("raises alerts for expired certificates", async () => {
    const alerts = await s.safetyHealth(mj);
    expect(alerts.map((a) => a.key)).toContain("training:expired");
  });
});

describe("fire and health and safety", () => {
  it("logs the fire walk, keeps the register and names fire wardens", async () => {
    await s.logChecklist(mj, staff, { checklist: "fire", ticked: [...CHECKLISTS.fire] });
    expect((await s.safetyDay(mj)).due.map((d) => d.label)).not.toContain("Fire safety walk");
    let reg = await s.safetyRegisterView(mj);
    expect(reg.started).toBe(false);
    await expect(s.logRegister(mj, staff, { kind: "drill", ok: true })).rejects.toThrow(/evacuation/);
    await s.logRegister(mj, staff, { kind: "drill", ok: true, seconds: 150, note: "Evening drill" });
    await s.logRegister(mj, staff, { kind: "alarm_test", ok: false, date: "2026-01-05", action: "Call point 2 faulty, engineer booked" });
    await s.setFireAssembly(mj, " Front car park ");
    await s.addExternalCert(mj, staff, { staffId: staff.id, course: "Fire warden", passedOn: "2026-06-01", expiresOn: "2099-06-01" });
    reg = await s.safetyRegisterView(await svc.venueBySlug("mj-oconnors"));
    expect(reg).toMatchObject({ started: true, assembly: "Front car park", wardens: [staff.name] });
    expect(reg.due.find((d) => d.kind === "drill")!.overdue).toBe(false);
    expect(reg.due.find((d) => d.kind === "alarm_test")).toMatchObject({ last: "2026-01-05", overdue: true });
    expect(reg.recent[0].r.seconds).toBe(150);
    expect((await s.safetyHealth(mj)).map((a) => a.key)).toContain("safety:register");
  });
});
