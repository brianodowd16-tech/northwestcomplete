"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { eur } from "./format";
import { submitHostedCheckout, type CheckoutInfo } from "./Ordering";
import { toast } from "./Toasts";

/** Buy tickets for one date of an event, through the venue's own checkout. */
export function TicketBuy({ slug, eventId, at, priceCents, left }: { slug: string; eventId: string; at: string; priceCents: number; left: number }) {
  const router = useRouter();
  const [qty, setQty] = useState(1);
  const [busy, setBusy] = useState(false);
  if (left <= 0) return <span className="chip plain">Sold out</span>;
  async function buy() {
    setBusy(true);
    try {
      const res = await fetch(`/api/v/${slug}/tickets`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ eventId, at, qty, idempotencyKey: crypto.randomUUID() }) });
      const d = (await res.json()) as { error?: string; orderId: string; checkout: CheckoutInfo | null };
      if (res.status === 401) { location.href = `/v/${slug}/login?next=${encodeURIComponent(location.pathname)}`; return; }
      if (!res.ok) throw new Error(d.error ?? "Couldn't buy tickets");
      const c = d.checkout;
      if (c?.redirect) return submitHostedCheckout(c.redirect);
      if (c?.provider === "revolut") {
        const { default: RevolutCheckout } = await import("@revolut/checkout");
        (await RevolutCheckout(c.token!, c.mode)).payWithPopup({ onSuccess: () => { toast("Paid: your tickets are under Your tickets", { kind: "ok" }); router.refresh(); }, onError: (err: unknown) => toast(String(err), { kind: "err" }) });
        return;
      }
      if (c?.provider === "mock") {
        const r = await fetch("/api/dev/mock-pay", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ slug, orderId: d.orderId }) });
        if (!r.ok) throw new Error("Test payment failed");
      }
      toast("Paid: your tickets are under Your tickets", { kind: "ok" });
      router.refresh();
    } catch (e) {
      toast((e as Error).message, { kind: "err" });
    } finally {
      setBusy(false);
    }
  }
  return (
    <span className="row" style={{ gap: 6 }}>
      <select value={qty} onChange={(e) => setQty(Number(e.target.value))} aria-label="Tickets" style={{ width: "auto" }}>
        {Array.from({ length: Math.min(10, left) }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n}</option>)}
      </select>
      <button className="btn sm" disabled={busy} onClick={buy}>{busy ? "…" : `Buy · ${eur(priceCents * qty)}`}</button>
    </span>
  );
}
