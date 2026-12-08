import { cookies } from "next/headers";
import { SITE_URL } from "@/lib/config";
import { fail, json } from "@/lib/http-utils";
import { clientKey, rateLimit } from "@/lib/ratelimit";
import { ADMIN_COOKIE, adminConfigured, checkAdminPassword, createAdminSession } from "@/lib/tokens";

export async function POST(request: Request) {
  if (!adminConfigured()) return fail("Set ADMIN_PASSWORD to enable the staff area.", 503);
  if (!rateLimit(`admin-login:${clientKey(request)}`, 10, 15 * 60_000)) return fail("Too many attempts. Try again in 15 minutes.", 429);
  const { password } = (await request.json().catch(() => ({}))) as { password?: string };
  if (!password || !checkAdminPassword(password)) return fail("That password isn't right.", 401);
  const s = createAdminSession();
  (await cookies()).set(ADMIN_COOKIE, s.value, { httpOnly: true, secure: SITE_URL.startsWith("https://"), sameSite: "lax", path: "/", maxAge: s.maxAge });
  return json({ ok: true });
}

export async function DELETE() {
  (await cookies()).delete(ADMIN_COOKIE);
  return json({ ok: true });
}
