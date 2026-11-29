"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "./Toasts";

/**
 * Snap a receipt: Claude reads it and it goes into the books. For a card line already in the bank (lineId) the
 * line is filed with it; otherwise it becomes a bill that matches the card payment later, or an expense claim.
 */
export function ReceiptReader({ endpoint, staff = [], units = [], lineId, ownMoney = false, label = "📷 Snap a receipt" }: { endpoint: string; staff?: { id: string; name: string }[]; units?: string[]; lineId?: string; ownMoney?: boolean; label?: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [claim, setClaim] = useState("");
  const [unit, setUnit] = useState("");
  const [own, setOwn] = useState(false);
  async function onFile(f: File | undefined) {
    if (!f) return;
    if (f.size > 4_500_000) return toast("That photo is too big: under 4.5 MB please", { kind: "err" });
    setBusy(true);
    const data = await new Promise<string>((res) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.readAsDataURL(f); });
    const res = await fetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "receipt", image: data, claimStaffId: claim, unit, lineId, ownMoney: own }) });
    const d = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return toast(d.error ?? "Couldn't read that receipt", { kind: "err" });
    toast(d.message, { kind: "ok" });
    router.refresh();
  }
  return (
    <div className="row wrap" style={{ justifyContent: "flex-start", gap: 6 }}>
      <label className={`btn sm ${lineId ? "ghost" : ""}`} style={{ cursor: "pointer" }}>{busy ? "Reading…" : label}<input type="file" accept="image/*" capture="environment" hidden disabled={busy} onChange={(e) => onFile(e.target.files?.[0])} /></label>
      {units.length > 0 && <select value={unit} onChange={(e) => setUnit(e.target.value)} aria-label="Business unit"><option value="">Business unit…</option>{units.map((u) => <option key={u} value={u}>{u}</option>)}</select>}
      {staff.length > 0 && <select value={claim} onChange={(e) => setClaim(e.target.value)} aria-label="Paid by"><option value="">Paid by the business</option>{staff.map((s) => <option key={s.id} value={s.id}>Paid by {s.name} (expense claim)</option>)}</select>}
      {ownMoney && <label className="toggle small"><input type="checkbox" checked={own} onChange={(e) => setOwn(e.target.checked)} /> I paid with my own money</label>}
    </div>
  );
}
