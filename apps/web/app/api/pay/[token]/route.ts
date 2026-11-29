import { payInvoiceOnline } from "@round/db/ledger";
import { allow, clientIp } from "@/lib/ratelimit";
import { appUrl, errorJson, json, providerFor } from "@/lib/server";
import { invoiceByToken } from "@round/db/ledger";

/** A customer starts paying an invoice online through the venue's own checkout. */
export async function POST(_req: Request, ctx: { params: Promise<{ token: string }> }) {
  try {
    if (!(await allow(`pay:${await clientIp()}`, 20, 3_600_000))) return json({ error: "Too many tries. Wait a little." }, 429);
    const token = (await ctx.params).token;
    const row = await invoiceByToken(token);
    if (!row) return json({ error: "Invoice not found" }, 404);
    const r = await payInvoiceOnline(token, await providerFor(row.v), appUrl());
    return json({ orderId: r.orderId, checkout: r.checkout && { ...r.checkout, mode: process.env.REVOLUT_MODE === "prod" ? "prod" : "sandbox" } });
  } catch (e) {
    return errorJson(e);
  }
}
