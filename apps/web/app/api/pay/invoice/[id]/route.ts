import { checkInvoicePayToken, invoicePayToken } from "@round/core";
import { InvoicePayError, settleInvoicePayment, startInvoicePayment } from "@round/db/membership";
import { completeProvider } from "@/lib/membership";
import { appUrl, sessionSecret } from "@/lib/server";

/** Starts a card payment for one of Complete's invoices. Only with the signed link from the invoice email. */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const id = (await ctx.params).id;
  const b = (await req.json().catch(() => ({}))) as { s?: string; action?: string; paymentId?: string };
  if (!checkInvoicePayToken(id, b.s, sessionSecret())) return Response.json({ error: "This link isn't valid" }, { status: 404 });
  const provider = completeProvider();
  if (!provider) return Response.json({ error: "Card payments aren't available right now. Please pay by bank transfer." }, { status: 503 });
  try {
    if (b.action === "test-pay") {
      if (provider.name !== "mock" || process.env.NODE_ENV === "production") return Response.json({ error: "Not available" }, { status: 400 });
      await settleInvoicePayment(String(b.paymentId));
      return Response.json({ ok: true });
    }
    const r = await startInvoicePayment(id, provider, appUrl(), `/pay/invoice/${id}?s=${invoicePayToken(id, sessionSecret())}`);
    return Response.json({ paymentId: r.payment.id, checkout: { ...r.checkout, mode: process.env.REVOLUT_MODE === "prod" ? "prod" : "sandbox" } });
  } catch (e) {
    if (e instanceof InvoicePayError) return Response.json({ error: e.message }, { status: 400 });
    throw e;
  }
}
