import { randomUUID } from "node:crypto";
import { latestAgeCheck, recordAgeDecision, startAgeCheck } from "@round/db/identity";
import { ageCheckProvider } from "@/lib/identity";
import { appUrl, currentGuest, errorJson, json } from "@/lib/server";

/** Starts an online age check (or, with the test provider outside production, decides one). */
export async function POST(req: Request) {
  try {
    const guest = await currentGuest();
    if (!guest) return json({ error: "Sign in first" }, 401);
    if (guest.ageVerifiedAt) return json({ message: "You're already age-verified" });
    const p = ageCheckProvider();
    if (!p) return json({ error: "Online age checks aren't available yet: show ID at the bar once" }, 503);
    const b = (await req.json().catch(() => ({}))) as { action?: string; next?: string };
    const back = typeof b.next === "string" && b.next.startsWith("/") && !b.next.startsWith("//") ? b.next : "/me";
    if (p.name === "test") {
      if (b.action === "pass" || b.action === "fail") {
        const c = await latestAgeCheck(guest.id);
        if (!c || c.status !== "pending") return json({ error: "Start a check first" }, 400);
        await recordAgeDecision({ sessionRef: c.sessionRef, approved: b.action === "pass", over18: b.action === "pass", reason: b.action === "pass" ? "Test pass" : "Test decline" });
        return json({ message: b.action === "pass" ? "Verified: you're 18 or over" : "Not verified" });
      }
      const ref = `test_${randomUUID()}`;
      await startAgeCheck(guest.id, "test", ref);
      return json({ url: `/me/age-check?next=${encodeURIComponent(back)}` });
    }
    const r = await fetch(`${p.base}/v1/sessions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-AUTH-CLIENT": p.apiKey },
      body: JSON.stringify({ verification: { callback: `${appUrl()}/me/age-check?next=${encodeURIComponent(back)}`, vendorData: guest.id } }),
    });
    const d = (await r.json().catch(() => ({}))) as { verification?: { id?: string; url?: string } };
    if (!r.ok || !d.verification?.id || !d.verification.url) return json({ error: "The age check couldn't start. Try again, or show ID at the bar." }, 502);
    await startAgeCheck(guest.id, "veriff", d.verification.id);
    return json({ url: d.verification.url });
  } catch (e) {
    return errorJson(e);
  }
}
