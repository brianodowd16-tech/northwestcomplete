import { quote, validateSignup } from "@round/core";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as admin from "./admin";
import { pool, systemDb } from "./index";
import * as ob from "./onboarding";
import * as t from "./schema";
import { seed } from "./seed";
import { resetDatabase } from "./setup";

process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? "postgres://round:round@localhost:5432/round_test";
const SECRET = "test-secret-0123456789";
beforeAll(async () => {
  await seed(await resetDatabase());
});
afterAll(() => pool().end());
const fee = async (venueId: string) => (await systemDb().select().from(t.subscription).where(eq(t.subscription.venueId, venueId)))[0].monthlyFeeCents;

describe("buying a plan", () => {
  it("signs up with the chosen modules: features on, subscription at the quoted price, and follows module changes", async () => {
    const base = { email: "gm@lakeside.example", ownerName: "Ciarán Moore", password: "lake-shore-mornings-7", venueName: "Lakeside Hotel", kind: "hotel", town: "Leitrim", tables: 10, exampleMenu: false, acceptTerms: true };
    expect(() => validateSignup({ ...base, kind: "bar", modules: ["hotel"] })).toThrow(/Hotel suite is for hotels/);
    expect(() => validateSignup({ ...base, modules: "books,rockets" })).toThrow(/Unknown module/);
    const input = validateSignup({ ...base, modules: "books,hotel,guests", venues: 1 });
    const { code } = await ob.requestSignupCode(input.email, SECRET);
    const { venue } = await ob.createBusiness(input, code, SECRET);
    expect(venue.features).toEqual(["books", "spending", "rooms", "functions", "experience", "events", "social", "spin", "groups"]);
    expect(await fee(venue.id)).toBe(quote({ modules: ["books", "hotel", "guests"], venues: 1 }).monthlyExVatCents);
    await admin.setFeatures(venue, [...venue.features!, "stock"]);
    expect(await fee(venue.id)).toBe(quote({ modules: ["books", "stock", "hotel", "guests"], venues: 1 }).monthlyExVatCents);
  });

  it("leaves a negotiated price alone when features change", async () => {
    const [v] = await systemDb().select().from(t.venue).where(eq(t.venue.slug, "mj-oconnors"));
    const before = await fee(v.id);
    await admin.setFeatures(v, ["books"]);
    expect(await fee(v.id)).toBe(before);
  });
});
