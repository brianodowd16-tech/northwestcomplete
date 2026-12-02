"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "./Toasts";

/** Adds a printer and keeps its server URL on screen until copied (it's shown only once). */
export function AddPrinter() {
  const router = useRouter();
  const [url, setUrl] = useState<string | null>(null);
  return (
    <form className="panel stack" onSubmit={async (e) => {
      e.preventDefault();
      const f = new FormData(e.currentTarget);
      const r = await fetch("/api/staff/printers", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "add", name: f.get("name"), station: f.get("station") }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) return toast(d.error ?? "Couldn't add the printer", { kind: "err" });
      setUrl(d.url);
      router.refresh();
    }}>
      <h3>Add a printer</h3>
      <div className="two">
        <label className="field">Name<input name="name" placeholder="e.g. Kitchen pass" /></label>
        <label className="field">Prints<select name="station"><option value="kitchen">Kitchen dockets</option><option value="bar">Bar dockets</option></select></label>
      </div>
      <button className="btn sm" style={{ alignSelf: "flex-start" }}>Add printer</button>
      {url && (
        <div className="notice stack" style={{ gap: 6 }}>
          <b>Enter this server URL in the printer&apos;s CloudPRNT settings. It&apos;s shown only once.</b>
          <code style={{ wordBreak: "break-all" }}>{url}</code>
          <button type="button" className="btn sm ghost" style={{ alignSelf: "flex-start" }} onClick={() => { navigator.clipboard?.writeText(url); toast("Copied", { kind: "ok" }); }}>Copy</button>
        </div>
      )}
      <span className="muted small">Works with Star printers that support CloudPRNT (e.g. TSP143IV, mC-Print3); set it to poll every 5 seconds. Each docket prints once; a printer that was offline prints what it missed from the last 12 hours.</span>
    </form>
  );
}
