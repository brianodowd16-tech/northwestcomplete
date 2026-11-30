import { normalisePhone, revolutClaims, signSession, verifySession } from "@round/core";
import { customerByRevolutSub, linkRevolut } from "@round/db/identity";
import { customerByPhone } from "@round/db/services";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { revolutIdConfig } from "@/lib/identity";
import { appUrl, sessionSecret, startGuestSession } from "@/lib/server";

/**
 * Back from Revolut: swap the code (with the PKCE verifier) for tokens, read the profile, then sign the guest in,
 * link an existing account by verified phone, or carry their verified details into sign-up.
 */
export async function GET(req: Request) {
  const cfg = revolutIdConfig();
  const jar = await cookies();
  const flowRaw = verifySession(jar.get("round_revolut_flow")?.value, "revolut", sessionSecret());
  jar.delete("round_revolut_flow");
  const flow = flowRaw ? (JSON.parse(flowRaw) as { verifier: string; state: string; slug: string; next: string }) : null;
  const back = (path: string) => NextResponse.redirect(new URL(path, appUrl()));
  const login = flow?.slug ? `/v/${flow.slug}/login` : "/me";
  const q = new URL(req.url).searchParams;
  if (!cfg || !flow || q.get("state") !== flow.state || !q.get("code")) return back(`${login}?revolut=failed`);
  try {
    const tok = await fetch(cfg.tokenUrl, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "authorization_code", code: q.get("code")!, redirect_uri: `${appUrl()}/api/auth/revolut/callback`, client_id: cfg.clientId, code_verifier: flow.verifier, ...(cfg.clientSecret ? { client_secret: cfg.clientSecret } : {}) }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!tok.ok) throw new Error(`token ${tok.status}`);
    const { access_token } = (await tok.json()) as { access_token: string };
    const ui = await fetch(cfg.userinfoUrl, { headers: { Authorization: `Bearer ${access_token}` }, signal: AbortSignal.timeout(15_000) });
    if (!ui.ok) throw new Error(`userinfo ${ui.status}`);
    const c = revolutClaims((await ui.json()) as Record<string, unknown>);
    const next = flow.next && flow.next.startsWith("/") && !flow.next.startsWith("//") ? flow.next : flow.slug ? `/v/${flow.slug}` : "/me";
    const known = await customerByRevolutSub(c.sub);
    if (known) {
      await startGuestSession(known.id);
      return back(next);
    }
    const phone = c.phone ? normalisePhone(c.phone) : null;
    const byPhone = phone ? await customerByPhone(phone) : null;
    if (byPhone) {
      await linkRevolut(byPhone.id, c.sub);
      await startGuestSession(byPhone.id);
      return back(next);
    }
    if (!phone) return back(`${login}?revolut=nophone`);
    // New guest: Revolut verified the phone, so sign-up can skip the text code.
    const opts = { httpOnly: true, sameSite: "lax" as const, path: "/", maxAge: 900, secure: appUrl().startsWith("https") };
    jar.set("round_verified_phone", signSession("phone", phone, sessionSecret(), 900_000), opts);
    jar.set("round_revolut_profile", signSession("revolut_profile", JSON.stringify({ sub: c.sub, name: c.name, email: c.email }), sessionSecret(), 900_000), opts);
    return back(`${login}?revolut=profile&next=${encodeURIComponent(next)}`);
  } catch (e) {
    console.error("revolut id", e);
    return back(`${login}?revolut=failed`);
  }
}
