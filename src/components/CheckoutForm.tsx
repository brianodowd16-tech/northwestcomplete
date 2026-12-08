"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { formatPrice } from "@/lib/money";
import { useCart } from "./cart";
import { Icon } from "./Icon";

function postToMyPos(url: string, fields: [string, string][]) {
  const form = document.createElement("form");
  form.method = "POST";
  form.action = url;
  form.acceptCharset = "UTF-8";
  for (const [name, value] of fields) {
    const input = document.createElement("input");
    input.type = "hidden";
    input.name = name;
    input.value = value;
    form.appendChild(input);
  }
  document.body.appendChild(form);
  form.submit();
}

export function CheckoutForm({ sandbox }: { sandbox: boolean }) {
  const { lines, ready, subtotalCents } = useCart();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState({ name: "", email: "", phone: "" });

  // Prefill from a previous booking or order on this device.
  useEffect(() => {
    try {
      const d = JSON.parse(localStorage.getItem("odowds-details-v1") || "null");
      if (d) setSaved({ name: d.name ?? "", email: d.email ?? "", phone: d.phone ?? "" });
    } catch {}
  }, []);

  if (!ready) return <div className="panel" style={{ minHeight: 300 }} aria-busy="true" />;
  if (!lines.length) {
    return (
      <div className="empty">
        <p className="lead" style={{ margin: "0 auto 24px" }}>Your basket is empty.</p>
        <Link href="/shop" className="btn btn--primary">Browse special offers</Link>
      </div>
    );
  }

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    const f = new FormData(e.currentTarget);
    const v = (k: string) => String(f.get(k) ?? "");
    try {
      const res = await fetch("/api/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          items: lines.map((l) => ({ id: l.id, qty: l.qty })),
          customer: { name: v("name"), email: v("email"), phone: v("phone") },
          fulfilment: "collect",
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Something went wrong. Please try again.");
      try {
        const prev = JSON.parse(localStorage.getItem("odowds-details-v1") || "{}");
        localStorage.setItem("odowds-details-v1", JSON.stringify({ ...prev, name: v("name"), email: v("email"), phone: v("phone") }));
      } catch {}
      postToMyPos(data.url, data.fields);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy(false);
    }
  }

  return (
    <form className="checkout" onSubmit={onSubmit}>
      <div className="panel">
        <div className="totals" style={{ marginTop: 0 }}>
          {lines.map((l) => (
            <div key={l.id}><span>{l.qty > 1 ? `${l.qty} × ` : ""}{l.name}</span><span>{formatPrice(l.priceCents * l.qty)}</span></div>
          ))}
          <div className="muted"><span>Click &amp; Collect, Carrick-on-Shannon</span><span>Included</span></div>
          <div className="grand"><span>Total</span><span>{formatPrice(subtotalCents)}</span></div>
        </div>
        {error && <p className="alert alert--error" role="alert">{error}</p>}
        <div className="field"><label htmlFor="name">Full name</label><input id="name" name="name" autoComplete="name" required minLength={2} maxLength={120} defaultValue={saved.name} key={`n${saved.name}`} /></div>
        <div className="row-2">
          <div className="field"><label htmlFor="email">Email</label><input id="email" name="email" type="email" autoComplete="email" required maxLength={120} defaultValue={saved.email} key={`e${saved.email}`} /></div>
          <div className="field"><label htmlFor="phone">Mobile <span className="muted">(optional)</span></label><input id="phone" name="phone" type="tel" autoComplete="tel" maxLength={30} defaultValue={saved.phone} key={`p${saved.phone}`} /></div>
        </div>
        <button type="submit" className="btn btn--primary btn--block" disabled={busy}>
          {busy ? "Taking you to secure payment…" : `Pay ${formatPrice(subtotalCents)} securely`}
        </button>
        <p className="secure">
          <Icon name="lock" size={14} /> Card payment by myPOS · <Link href="/terms" className="link">Terms &amp; returns</Link>
        </p>
        {sandbox && <p className="sandbox-note">Test mode: use card 4006 0900 0000 0007, expiry 12/30, any CVC. No money is taken.</p>}
      </div>
    </form>
  );
}
