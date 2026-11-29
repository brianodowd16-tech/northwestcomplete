"use client";
import { useState } from "react";
import { submitHostedCheckout, type CheckoutInfo } from "./Ordering";

/** Pay an invoice by card through the venue's own checkout. */
export function PayInvoice({ token, label }: { token: string; label: string }) {
  const [state, setState] = useState<"idle" | "busy" | "paid" | string>("idle");
  async function go() {
    setState("busy");
    try {
      const r = await fetch(`/api/pay/${token}`, { method: "POST" });
      const d = (await r.json()) as { error?: string; checkout: CheckoutInfo | null };
      if (!r.ok) throw new Error(d.error ?? "Couldn't start the payment");
      const c = d.checkout!;
      if (c.redirect) return submitHostedCheckout(c.redirect);
      if (c.provider === "revolut") {
        const { default: RevolutCheckout } = await import("@revolut/checkout");
        (await RevolutCheckout(c.token!, c.mode)).payWithPopup({ onSuccess: () => setState("paid"), onError: (e: unknown) => setState(String(e)) });
        return;
      }
      setState("Test mode: this venue isn't taking real payments yet.");
    } catch (e) {
      setState((e as Error).message);
    }
  }
  if (state === "paid") return <div className="notice">Thank you! Your payment is being confirmed.</div>;
  return (
    <>
      <button className="btn block" disabled={state === "busy"} onClick={go}>{state === "busy" ? "…" : label}</button>
      {state !== "idle" && state !== "busy" && <div className="error">{state}</div>}
    </>
  );
}
