"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { submitHostedCheckout, type CheckoutInfo } from "./Ordering";
import { toast } from "./Toasts";

/** Pays one of Complete's invoices by card through Complete's own checkout (signed link only). */
export function InvoicePay({ id, s, label }: { id: string; s: string; label: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const post = (body: object) => fetch(`/api/pay/invoice/${id}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ s, ...body }) });
  async function go() {
    setBusy(true);
    try {
      const res = await post({});
      const d = (await res.json()) as { error?: string; paymentId: string; checkout: CheckoutInfo };
      if (!res.ok) throw new Error(d.error ?? "Something went wrong");
      const c = d.checkout;
      if (c.redirect) return submitHostedCheckout(c.redirect);
      if (c.provider === "revolut") {
        const { default: RevolutCheckout } = await import("@revolut/checkout");
        (await RevolutCheckout(c.token!, c.mode)).payWithPopup({ onSuccess: () => { toast("Paid. Thank you!", { kind: "ok" }); setTimeout(() => router.refresh(), 2000); }, onError: (err: unknown) => toast(String(err), { kind: "err" }) });
        return;
      }
      const r = await post({ action: "test-pay", paymentId: d.paymentId });
      if (!r.ok) throw new Error("Test payment failed");
      toast("Paid (test payment). Thank you!", { kind: "ok" });
      router.refresh();
    } catch (e) {
      toast((e as Error).message, { kind: "err" });
    } finally {
      setBusy(false);
    }
  }
  return <button className="btn" disabled={busy} onClick={go}>{busy ? "…" : label}</button>;
}
