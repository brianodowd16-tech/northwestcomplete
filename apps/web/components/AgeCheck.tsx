"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "./Toasts";

/** Starts the online age check; with the test provider, pass/decline buttons stand in for the ID app. */
export function AgeCheck({ next, test, pending, label = "Verify my age online" }: { next: string; test: boolean; pending?: boolean; label?: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  async function go(action?: "pass" | "fail") {
    setBusy(true);
    const r = await fetch("/api/me/age-check", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, next }) });
    const d = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) return toast(d.error ?? "Couldn't start the check", { kind: "err" });
    if (d.url) return d.url.startsWith("/") ? router.push(d.url) : (window.location.href = d.url);
    toast(d.message, { kind: "ok" });
    router.refresh();
  }
  return (
    <div className="row wrap" style={{ justifyContent: "flex-start", gap: 8 }}>
      {!(test && pending) && <button className="btn" disabled={busy} onClick={() => go()}>{busy ? "Starting…" : label}</button>}
      {test && pending && <><button className="btn" disabled={busy} onClick={() => go("pass")}>Test: pass (18+)</button><button className="btn ghost" disabled={busy} onClick={() => go("fail")}>Test: decline</button></>}
    </div>
  );
}
