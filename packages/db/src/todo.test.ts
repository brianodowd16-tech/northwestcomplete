import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { logComplaint } from "./experience";
import { pool, systemDb } from "./index";
import { saveSop } from "./knowhow";
import { reportTask } from "./maintenance";
import { requestLeave } from "./people";
import { addPoint } from "./safety";
import * as t from "./schema";
import { seed } from "./seed";
import * as svc from "./services";
import { resetDatabase } from "./setup";
import { managerTodo, staffTodo } from "./todo";

process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? "postgres://round:round@localhost:5432/round_test";
let mj: svc.Venue, staff: svc.Staff;

beforeAll(async () => {
  await seed(await resetDatabase());
  mj = await svc.venueBySlug("mj-oconnors");
  [staff] = await systemDb().select().from(t.staffUser).where(eq(t.staffUser.venueId, mj.id)).limit(1);
});
afterAll(() => pool().end());

describe("to do", () => {
  it("gathers what needs a staff member from every module, most urgent first", async () => {
    expect(await staffTodo(mj, staff)).toEqual(expect.arrayContaining([expect.objectContaining({ key: "courses" })]));
    await addPoint(mj, "Bar fridge", "fridge");
    await reportTask(mj, { staff }, { title: "Fire door stuck", priority: "urgent" });
    await saveSop(mj, { title: "Cashing up", category: "cash", body: "1. Count the float" });
    await logComplaint(mj, staff, { source: "in_person", category: "service", summary: "Slow drinks" });
    const keys = (await staffTodo(mj, staff)).map((i) => i.key);
    expect(keys[0]).toBe("urgent");
    expect(keys).toEqual(expect.arrayContaining(["checks", "sops", "complaints", "courses"]));
  });

  it("lists a manager's decisions and drops modules a venue switched off", async () => {
    await requestLeave(mj, staff, { kind: "annual", from: new Date(Date.now() + 9 * 86_400_000).toISOString().slice(0, 10), to: new Date(Date.now() + 9 * 86_400_000).toISOString().slice(0, 10) });
    expect((await managerTodo(mj)).map((i) => i.key)).toEqual(expect.arrayContaining(["complaints", "leave"]));
    const off = { ...mj, features: ["books"] };
    expect(await managerTodo(off)).toEqual([]);
    expect((await staffTodo(off, staff)).map((i) => i.key)).toEqual([]);
    expect((await svc.venueBySlug("mj-oconnors")).features).toBeNull();
  });
});
