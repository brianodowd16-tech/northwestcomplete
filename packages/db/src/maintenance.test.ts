import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { pool, systemDb } from "./index";
import * as M from "./maintenance";
import * as t from "./schema";
import { seed } from "./seed";
import * as svc from "./services";
import { resetDatabase } from "./setup";

process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? "postgres://round:round@localhost:5432/round_test";
let mj: svc.Venue, drum: svc.Venue, staff: svc.Staff;
const PHOTO = "data:image/jpeg;base64," + Buffer.from("fake-jpeg").toString("base64");

beforeAll(async () => {
  await seed(await resetDatabase());
  mj = await svc.venueBySlug("mj-oconnors");
  drum = await svc.venueBySlug("drumhierny");
  [staff] = await systemDb().select().from(t.staffUser).where(eq(t.staffUser.venueId, mj.id)).limit(1);
});
afterAll(() => pool().end());

describe("fix", () => {
  it("takes a photo report by QR, assigns it, and closes it with proof", async () => {
    const gents = await M.addLocation(mj, "Gents");
    expect((await M.locationByCode(mj, gents.code))?.id).toBe(gents.id);
    expect(await M.locationByCode(drum, gents.code)).toBeNull();
    const task = await M.reportTask(mj, { name: "A guest" }, { locationId: gents.id, title: "Tap dripping", priority: "urgent", photo: PHOTO });
    await M.updateTask(mj, staff, task.id, { status: "doing", assignedTo: staff.id });
    const open = await M.tasks(mj);
    expect(open[0]).toMatchObject({ location: "Gents", assignee: staff.name });
    expect(open[0].photos).toHaveLength(1);
    expect(await M.photo(drum, open[0].photos[0].id)).toBeNull(); // other venues can't see it
    expect((await M.photo(mj, open[0].photos[0].id))?.mime).toBe("image/jpeg");
    await M.completeTask(mj, staff, task.id, { note: "New washer", photo: PHOTO });
    await expect(M.completeTask(mj, staff, task.id, {})).rejects.toThrow(/Already/);
    expect((await M.tasks(mj, { done: true }))[0].photos).toHaveLength(2);
  });

  it("gives a contractor a link that works until the job is done", async () => {
    const task = await M.reportTask(mj, { staff }, { title: "Keg cooler not cooling", priority: "urgent" });
    const token = await M.contractorLink(mj, task.id, "Cold Air Ltd");
    expect((await M.taskByToken(token))?.task.title).toBe("Keg cooler not cooling");
    await M.contractorDone(mj, token, { note: "Recharged gas" });
    expect(await M.taskByToken(token)).toBeNull();
    const csv = await M.fixCsv(mj, "2000-01-01", "2100-01-01");
    expect(csv).toContain("Recharged gas");
    expect(csv).toContain("Cold Air Ltd");
  });
});

describe("plan", () => {
  it("creates the next planned task within a week of due, one at a time, and asks for proof", async () => {
    const p = await M.addPlan(mj, { title: "Gas safety inspection", every: "year", startOn: new Date().toISOString().slice(0, 10), proof: true });
    expect(await M.syncPlans(mj)).toBe(0); // already created by addPlan
    const [task] = (await M.tasks(mj)).filter((x) => x.task.planId === p.id);
    expect(task).toBeTruthy();
    await expect(M.completeTask(mj, staff, task.task.id, {})).rejects.toThrow(/proof/);
    await M.completeTask(mj, staff, task.task.id, { note: "Cert GS-1234, Gas Safe Ltd" });
    expect(await M.syncPlans(mj)).toBe(0); // next one is a year away
    const [row] = (await M.plans(mj)).filter((x) => x.plan.id === p.id);
    expect(row.lastDone).toBeTruthy();
    expect(row.nextDue > new Date().toISOString().slice(0, 10)).toBe(true);
  });

  it("reports repeat faults and alerts on stale urgent jobs", async () => {
    const cellar = await M.addLocation(mj, "Cellar");
    for (let i = 0; i < 3; i++) await M.reportTask(mj, { staff }, { locationId: cellar.id, title: `Leak ${i}` });
    expect((await M.fixReport(mj)).repeat).toContainEqual({ location: "Cellar", count: 3 });
    const old = await M.reportTask(mj, { staff }, { title: "Fire door won't close", priority: "urgent" });
    await systemDb().update(t.fixTask).set({ createdAt: new Date(Date.now() - 30 * 3_600_000) }).where(eq(t.fixTask.id, old.id));
    expect((await M.fixHealth(mj)).map((a) => a.key)).toContain("fix:urgent");
  });
});

describe("starter list", () => {
  it("spreads the starter jobs so only the weekly ones are due now", async () => {
    const drum2 = await svc.venueBySlug("drumhierny");
    await M.addStarterPlans(drum2);
    const open = await M.tasks(drum2);
    expect(open.map((r) => r.task.title).sort()).toEqual(["Clean beer lines", "Descale coffee machine and glass washer", "Flush little-used taps and showers (legionella)", "Test emergency lighting and fire alarm"]); // weekly now, monthly within the week's lead
  });
});
