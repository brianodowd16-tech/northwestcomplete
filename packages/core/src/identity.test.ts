import { createHash, createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { authorizeUrl, pkcePair, revolutClaims, veriffDecision, veriffSignatureOk } from "./identity";

describe("Sign in with Revolut", () => {
  it("builds a PKCE S256 request", () => {
    const p = pkcePair();
    expect(p.challenge).toBe(createHash("sha256").update(p.verifier).digest("base64url"));
    const u = new URL(authorizeUrl({ clientId: "cid", authorizeUrl: "https://id.example/authorize", tokenUrl: "", userinfoUrl: "", scope: "openid email phone" }, { state: "s1", challenge: p.challenge, redirectUri: "https://complete.pub/api/auth/revolut/callback" }));
    expect(Object.fromEntries(u.searchParams)).toMatchObject({ response_type: "code", client_id: "cid", state: "s1", code_challenge_method: "S256", code_challenge: p.challenge });
  });
  it("only trusts verified contact details", () => {
    expect(revolutClaims({ sub: "u1", email: "a@x.ie", email_verified: true, phone_number: "+353871234567", phone_number_verified: false, given_name: "Aoife", family_name: "Byrne" })).toEqual({ sub: "u1", name: "Aoife Byrne", email: "a@x.ie", phone: null });
    expect(() => revolutClaims({})).toThrow();
  });
});

describe("online age checks (Veriff)", () => {
  const now = new Date("2026-11-30T12:00:00Z");
  it("checks the signature over the raw body", () => {
    const body = '{"status":"success"}';
    expect(veriffSignatureOk(body, "sh", createHmac("sha256", "sh").update(body).digest("hex"))).toBe(true);
    expect(veriffSignatureOk(body + " ", "sh", createHmac("sha256", "sh").update(body).digest("hex"))).toBe(false);
  });
  it("passes only an approved check showing 18 or over", () => {
    expect(veriffDecision({ verification: { id: "v1", status: "approved", person: { dateOfBirth: "2008-11-30" } } }, now)).toMatchObject({ over18: true });
    expect(veriffDecision({ verification: { id: "v1", status: "approved", person: { dateOfBirth: "2008-12-01" } } }, now)).toMatchObject({ approved: true, over18: false });
    expect(veriffDecision({ verification: { id: "v1", status: "approved", person: {} } }, now).over18).toBe(false);
    expect(veriffDecision({ verification: { id: "v1", status: "declined", person: { dateOfBirth: "1990-01-01" } } }, now)).toMatchObject({ approved: false, over18: false });
  });
});
