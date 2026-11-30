import { authorizeUrl, pkcePair, signSession } from "@round/core";
import { randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { revolutIdConfig } from "@/lib/identity";
import { appUrl, sessionSecret } from "@/lib/server";

/** Starts "Continue with Revolut": PKCE pair and state kept in a short-lived signed cookie. */
export async function GET(req: Request) {
  const cfg = revolutIdConfig();
  if (!cfg) return new NextResponse("Not available", { status: 404 });
  const q = new URL(req.url).searchParams;
  const slug = (q.get("slug") ?? "").replace(/[^a-z0-9-]/g, "").slice(0, 60);
  const next = q.get("next") ?? "";
  const { verifier, challenge } = pkcePair();
  const state = randomBytes(18).toString("base64url");
  (await cookies()).set("round_revolut_flow", signSession("revolut", JSON.stringify({ verifier, state, slug, next }), sessionSecret(), 600_000), { httpOnly: true, sameSite: "lax", path: "/", maxAge: 600, secure: appUrl().startsWith("https") });
  return NextResponse.redirect(authorizeUrl(cfg, { state, challenge, redirectUri: `${appUrl()}/api/auth/revolut/callback` }));
}
