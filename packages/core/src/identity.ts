/**
 * Sign-in with Revolut (Revolut ID: OAuth 2.0 + PKCE) and online age checks (Veriff document + selfie, or a
 * test provider). Only the outcome is kept: never document images, numbers or selfies.
 */
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { ageOn } from "./pricing";

// ---------------------------------------------------------------- PKCE (RFC 7636)

export function pkcePair() {
  const verifier = randomBytes(48).toString("base64url");
  return { verifier, challenge: createHash("sha256").update(verifier).digest("base64url") };
}

export interface OidcConfig { clientId: string; authorizeUrl: string; tokenUrl: string; userinfoUrl: string; scope: string }

export function authorizeUrl(cfg: OidcConfig, input: { state: string; challenge: string; redirectUri: string }) {
  const q = new URLSearchParams({ response_type: "code", client_id: cfg.clientId, redirect_uri: input.redirectUri, scope: cfg.scope, state: input.state, code_challenge: input.challenge, code_challenge_method: "S256" });
  return `${cfg.authorizeUrl}${cfg.authorizeUrl.includes("?") ? "&" : "?"}${q}`;
}

/** The claims we use from Revolut ID: the stable subject, and contact details only when Revolut says they're verified. */
export function revolutClaims(u: Record<string, unknown>) {
  const sub = String(u.sub ?? "");
  if (!sub) throw new Error("No subject in the Revolut ID response");
  return {
    sub,
    name: typeof u.name === "string" ? u.name : [u.given_name, u.family_name].filter((x) => typeof x === "string").join(" ") || null,
    email: u.email_verified === true && typeof u.email === "string" ? u.email : null,
    phone: u.phone_number_verified === true && typeof u.phone_number === "string" ? u.phone_number : null,
  };
}

// ---------------------------------------------------------------- age checks

/** Veriff signs each decision: X-HMAC-SIGNATURE = hex HMAC-SHA256 of the raw body with the shared secret. */
export function veriffSignatureOk(rawBody: string, sharedSecret: string, header: string | null) {
  if (!header || !sharedSecret) return false;
  const want = createHmac("sha256", sharedSecret).update(rawBody, "utf8").digest("hex");
  const got = header.trim().toLowerCase();
  return want.length === got.length && timingSafeEqual(Buffer.from(want), Buffer.from(got));
}

export interface AgeDecision { sessionRef: string; approved: boolean; over18: boolean; reason: string }

/** Reads a Veriff decision: approved and a date of birth showing 18 or over. Anything else isn't a pass. */
export function veriffDecision(body: { verification?: { id?: string; status?: string; vendorData?: string; reason?: string | null; person?: { dateOfBirth?: string | null } } }, now = new Date()): AgeDecision {
  const v = body.verification ?? {};
  const id = String(v.id ?? "");
  if (!id) throw new Error("No verification id");
  const approved = v.status === "approved";
  const dob = v.person?.dateOfBirth ?? null;
  const over18 = approved && !!dob && /^\d{4}-\d{2}-\d{2}$/.test(dob) && ageOn(dob, now) >= 18;
  return { sessionRef: id, approved, over18, reason: approved ? (over18 ? "Approved: 18 or over" : "Approved, but not shown to be 18 or over") : `Not approved (${v.status ?? "unknown"}${v.reason ? `: ${v.reason}` : ""})` };
}
