import type { AgeDecision } from "@round/core";
import { and, desc, eq } from "drizzle-orm";
import { systemDb } from "./index";
import * as t from "./schema";

/** Guest-level identity: Revolut sign-in links and online age checks (outcomes only). */

export async function customerByRevolutSub(sub: string) {
  const [c] = await systemDb().select().from(t.customer).where(eq(t.customer.revolutSub, sub));
  return c ?? null;
}

export async function linkRevolut(customerId: string, sub: string) {
  await systemDb().update(t.customer).set({ revolutSub: sub }).where(eq(t.customer.id, customerId));
}

export async function startAgeCheck(customerId: string, provider: string, sessionRef: string) {
  await systemDb().insert(t.ageCheck).values({ customerId, provider, sessionRef }).onConflictDoNothing();
}

/**
 * Records a provider's decision once. A pass marks the guest as age-verified at every venue on Complete,
 * so the bar no longer has to check their ID on a first drinks order (staff may still ask).
 */
export async function recordAgeDecision(d: AgeDecision) {
  return systemDb().transaction(async (tx) => {
    const [c] = await tx.update(t.ageCheck).set({ status: d.over18 ? "passed" : "failed", reason: d.reason, decidedAt: new Date() }).where(and(eq(t.ageCheck.sessionRef, d.sessionRef), eq(t.ageCheck.status, "pending"))).returning();
    if (!c) return null;
    if (d.over18) await tx.update(t.customer).set({ ageVerifiedAt: new Date(), ageVerificationMethod: "online_check" }).where(eq(t.customer.id, c.customerId));
    return c;
  });
}

export async function latestAgeCheck(customerId: string) {
  const [c] = await systemDb().select().from(t.ageCheck).where(eq(t.ageCheck.customerId, customerId)).orderBy(desc(t.ageCheck.createdAt)).limit(1);
  return c ?? null;
}

export async function ageCheckByRef(sessionRef: string) {
  const [c] = await systemDb().select().from(t.ageCheck).where(eq(t.ageCheck.sessionRef, sessionRef));
  return c ?? null;
}
