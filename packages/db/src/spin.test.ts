import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { pool, systemDb } from "./index";
import * as t from "./schema";
import { seed } from "./seed";
import * as svc from "./services";
import { resetDatabase } from "./setup";
import { spin, spinStatus } from "./spin";

process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? "postgres://round:round@localhost:5432/round_test";
let mj: svc.Venue, g: svc.Customer, stranger: svc.Customer;
const points = async () => (await systemDb().select({ n: sql<number>`coalesce(sum(${t.loyaltyLedger.delta}),0)::int` }).from(t.loyaltyLedger).where(eq(t.loyaltyLedger.reason, "daily_spin")))[0].n;

beforeAll(async () => {
  await seed(await resetDatabase());
  mj = await svc.venueBySlug("mj-oconnors");
  g = await svc.createCustomer({ phone: "+353871119001", name: "Sean Daly", email: "sean@x.ie", dateOfBirth: "1990-01-01", marketingConsent: false });
  stranger = await svc.createCustomer({ phone: "+353871119002", name: "Not Joined", email: "nj@x.ie", dateOfBirth: "1990-01-01", marketingConsent: false });
  await svc.ensureMembership(mj, g.id);
});
afterAll(() => pool().end());

describe("daily spin", () => {
  it("gives members one free spin a day, credited as points", async () => {
    const day1 = new Date("2026-12-05T20:00:00Z");
    expect(await spinStatus(mj, g.id, day1)).toMatchObject({ enabled: true, member: true, available: true });
    const r = await spin(mj, g.id, day1, () => 0.999);
    expect(r.points).toBe(100);
    expect(await points()).toBe(100);
    await expect(spin(mj, g.id, day1)).rejects.toThrow(/tomorrow/);
    expect(await spinStatus(mj, g.id, day1)).toMatchObject({ available: false, last: { points: 100 } });
    await spin(mj, g.id, new Date("2026-12-06T09:00:00Z"), () => 0);
    expect(await points()).toBe(105);
  });

  it("only for members, and only where the venue has it on", async () => {
    await expect(spin(mj, stranger.id)).rejects.toThrow(/Join/);
    expect(await spinStatus({ ...mj, features: ["books"] }, g.id)).toEqual({ enabled: false });
    await expect(spin({ ...mj, features: ["books"] }, g.id)).rejects.toThrow(/isn't on/);
  });

  it("can't be spun twice by racing two requests", async () => {
    const day = new Date("2026-12-07T12:00:00Z");
    const results = await Promise.allSettled([spin(mj, g.id, day), spin(mj, g.id, day), spin(mj, g.id, day)]);
    expect(results.filter((x) => x.status === "fulfilled")).toHaveLength(1);
  });
});
