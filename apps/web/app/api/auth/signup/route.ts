import { verifySession } from "@round/core";
import { createCustomer } from "@round/db/services";
import { linkRevolut } from "@round/db/identity";
import { cookies } from "next/headers";
import { errorJson, json, sessionSecret, startGuestSession } from "@/lib/server";

export async function POST(req: Request) {
  try {
    const jar = await cookies();
    const phone = verifySession(jar.get("round_verified_phone")?.value, "phone", sessionSecret());
    if (!phone) return json({ error: "Verify your phone number first" }, 400);
    const body = (await req.json()) as { name?: string; email?: string; dateOfBirth?: string; marketingConsent?: boolean };
    const c = await createCustomer({
      phone,
      name: body.name ?? "",
      email: body.email ?? "",
      dateOfBirth: body.dateOfBirth ?? "",
      marketingConsent: body.marketingConsent === true,
    });
    jar.delete("round_verified_phone");
    // Came through "Continue with Revolut": link it, so next time it signs straight in.
    const rp = verifySession(jar.get("round_revolut_profile")?.value, "revolut_profile", sessionSecret());
    if (rp) {
      await linkRevolut(c.id, (JSON.parse(rp) as { sub: string }).sub).catch(() => {});
      jar.delete("round_revolut_profile");
    }
    await startGuestSession(c.id);
    return json({ status: "signed_in" });
  } catch (e) {
    return errorJson(e);
  }
}
