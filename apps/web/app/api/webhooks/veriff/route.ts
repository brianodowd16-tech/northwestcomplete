import { veriffDecision, veriffSignatureOk } from "@round/core";
import { recordAgeDecision } from "@round/db/identity";
import { ageCheckProvider } from "@/lib/identity";

/** Veriff decision webhook: signed body checked, then only the outcome is kept (no images, no document numbers). */
export async function POST(req: Request) {
  const p = ageCheckProvider();
  if (p?.name !== "veriff") return new Response("Not configured", { status: 404 });
  const raw = await req.text();
  if (!veriffSignatureOk(raw, p.sharedSecret, req.headers.get("x-hmac-signature"))) return new Response("Bad signature", { status: 401 });
  let d;
  try {
    d = veriffDecision(JSON.parse(raw), new Date());
  } catch {
    return new Response("Ignored"); // not a decision we act on
  }
  await recordAgeDecision(d); // once: a repeat finds the check already decided
  return new Response("OK");
}
