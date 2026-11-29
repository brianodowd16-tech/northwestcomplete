import { staffReceipt } from "@round/db/spending";
import { venueById } from "@round/db/services";
import { assistantConfigured } from "@/lib/assistant";
import { allow } from "@/lib/ratelimit";
import { readReceipt } from "@/lib/receipts";
import { currentStaff, errorJson, json } from "@/lib/server";

/** A team member snaps a receipt for something bought for the business (company card or their own money). */
export async function POST(req: Request) {
  try {
    const staff = await currentStaff();
    if (!staff) return json({ error: "Sign in" }, 401);
    if (!assistantConfigured()) return json({ error: "Receipt reading needs ANTHROPIC_API_KEY on the server" }, 503);
    if (!(await allow(`receipt:${staff.id}`, 40, 3_600_000))) return json({ error: "That's a lot of receipts: try again in a while" }, 429);
    const b = (await req.json()) as { image?: string; unit?: string; ownMoney?: boolean };
    const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(String(b.image ?? ""));
    if (!m) return json({ error: "Send a JPEG, PNG or WebP photo" }, 400);
    const r = await readReceipt(m[2], m[1] as "image/jpeg" | "image/png" | "image/webp");
    await staffReceipt(staff, await venueById(staff.venueId), r, b.unit || null, b.ownMoney === true);
    return json({ message: `${r.supplier}, €${(r.totalCents / 100).toFixed(2)}: ${b.ownMoney ? "you'll be repaid" : "it'll match the card payment"}. Thanks!` });
  } catch (e) {
    return errorJson(e);
  }
}
