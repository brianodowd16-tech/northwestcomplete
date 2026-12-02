"use client";
import { toast } from "./Toasts";

/** Opens another venue of the same business (managers with an account there). */
export function VenueSwitch({ slug, label }: { slug: string; label: string }) {
  return (
    <button className="btn sm ghost" onClick={async () => {
      const r = await fetch("/api/staff/switch", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ slug }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) return toast(d.error ?? "Couldn't switch", { kind: "err" });
      location.href = d.href;
    }}>{label}</button>
  );
}
