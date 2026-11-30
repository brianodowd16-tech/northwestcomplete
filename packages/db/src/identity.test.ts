import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as id from "./identity";
import { pool, systemDb } from "./index";
import { deleteGuest, exportGuestData } from "./privacy";
import * as t from "./schema";
import { seed } from "./seed";
import * as svc from "./services";
import { resetDatabase } from "./setup";

process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? "postgres://round:round@localhost:5432/round_test";
let g: svc.Customer;

beforeAll(async () => {
  await seed(await resetDatabase());
  g = await svc.createCustomer({ phone: "+353871117001", name: "Aoife Brennan", email: "aoife@x.ie", dateOfBirth: "1995-05-05", marketingConsent: false });
});
afterAll(() => pool().end());
const fresh = async () => (await systemDb().select().from(t.customer).where(eq(t.customer.id, g.id)))[0];

describe("Revolut sign-in and online age checks", () => {
  it("links a Revolut account once and finds the guest by it", async () => {
    await id.linkRevolut(g.id, "rev-sub-1");
    expect((await id.customerByRevolutSub("rev-sub-1"))?.id).toBe(g.id);
    expect(await id.customerByRevolutSub("nobody")).toBeNull();
  });

  it("a decline changes nothing; a pass verifies the guest once, keeping only the outcome", async () => {
    await id.startAgeCheck(g.id, "test", "s1");
    await id.recordAgeDecision({ sessionRef: "s1", approved: false, over18: false, reason: "declined" });
    expect((await fresh()).ageVerifiedAt).toBeNull();
    expect((await id.latestAgeCheck(g.id))?.status).toBe("failed");

    await id.startAgeCheck(g.id, "test", "s2");
    expect(await id.recordAgeDecision({ sessionRef: "s2", approved: true, over18: true, reason: "ok" })).not.toBeNull();
    expect(await id.recordAgeDecision({ sessionRef: "s2", approved: false, over18: false, reason: "late" })).toBeNull(); // repeat ignored
    const c = await fresh();
    expect(c.ageVerifiedAt).not.toBeNull();
    expect(c.ageVerificationMethod).toBe("online_check");
  });

  it("exports the checks and unlinks Revolut on delete", async () => {
    const data = await exportGuestData(g.id);
    expect(data!.ageChecks).toHaveLength(2);
    expect(data!.revolutLinked).toBe(true);
    await deleteGuest(g.id);
    expect((await fresh()).revolutSub).toBeNull();
  });
});
