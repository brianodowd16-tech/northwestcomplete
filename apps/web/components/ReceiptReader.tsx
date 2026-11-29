"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "./Toasts";

/** Snap a receipt: Claude reads it and the bill (or staff expense claim) is added. */
export function ReceiptReader({ endpoint, staff }: { endpoint: string; staff: { id: string; name: string }[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [claim, setClaim] = useState("");
  async function onFile(f: File | undefined) {
    if (!f) return;
    if (f.size > 4_500_000) return toast("That photo is too big: under 4.5 MB please", { kind: "err" });
    setBusy(true);
    const data = await new Promise<string>((res) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.readAsDataURL(f); });
    const res = await fetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "receipt", image: data, claimStaffId: claim }) });
    const d = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return toast(d.error ?? "Couldn't read that receipt", { kind: "err" });
    toast(d.message, { kind: "ok" });
    router.refresh();
  }
  return (
    <div className="row wrap" style={{ justifyContent: "flex-start", gap: 6 }}>
      <label className="btn sm" style={{ cursor: "pointer" }}>{busy ? "Reading…" : "📷 Snap a receipt"}<input type="file" accept="image/*" capture="environment" hidden disabled={busy} onChange={(e) => onFile(e.target.files?.[0])} /></label>
      <select value={claim} onChange={(e) => setClaim(e.target.value)} aria-label="Paid by"><option value="">Paid by the business</option>{staff.map((s) => <option key={s.id} value={s.id}>Paid by {s.name} (expense claim)</option>)}</select>
    </div>
  );
}
