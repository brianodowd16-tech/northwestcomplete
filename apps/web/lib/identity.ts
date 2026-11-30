import "server-only";
import type { OidcConfig } from "@round/core";

/**
 * "Continue with Revolut" (Revolut ID). Every address comes from settings (they're issued with the client in
 * the Revolut developer portal), so the button only appears once it's configured.
 */
export function revolutIdConfig(): (OidcConfig & { clientSecret: string | null }) | null {
  const e = process.env;
  if (!e.REVOLUT_ID_CLIENT_ID || !e.REVOLUT_ID_AUTHORIZE_URL || !e.REVOLUT_ID_TOKEN_URL || !e.REVOLUT_ID_USERINFO_URL) return null;
  return { clientId: e.REVOLUT_ID_CLIENT_ID, authorizeUrl: e.REVOLUT_ID_AUTHORIZE_URL, tokenUrl: e.REVOLUT_ID_TOKEN_URL, userinfoUrl: e.REVOLUT_ID_USERINFO_URL, scope: e.REVOLUT_ID_SCOPE || "openid email phone profile", clientSecret: e.REVOLUT_ID_CLIENT_SECRET || null };
}

/**
 * The online age check: Veriff (document + selfie, AGE_CHECK=veriff with VERIFF_API_KEY / VERIFF_SHARED_SECRET),
 * or a test provider outside production. Null means only the bar's ID check is offered.
 */
export function ageCheckProvider(): { name: "veriff"; apiKey: string; sharedSecret: string; base: string } | { name: "test" } | null {
  const e = process.env;
  if (e.AGE_CHECK === "veriff" && e.VERIFF_API_KEY && e.VERIFF_SHARED_SECRET) return { name: "veriff", apiKey: e.VERIFF_API_KEY, sharedSecret: e.VERIFF_SHARED_SECRET, base: e.VERIFF_BASE_URL || "https://stationapi.veriff.com" };
  if (e.NODE_ENV !== "production") return { name: "test" };
  return null;
}
