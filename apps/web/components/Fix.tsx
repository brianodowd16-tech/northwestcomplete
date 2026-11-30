"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "./Toasts";

/** Shrinks a photo in the browser (longest side 1280 px, JPEG) so uploads stay small on 4G. */
export async function shrink(file: File): Promise<string> {
  const img = await createImageBitmap(file);
  const scale = Math.min(1, 1280 / Math.max(img.width, img.height));
  const c = document.createElement("canvas");
  c.width = Math.round(img.width * scale);
  c.height = Math.round(img.height * scale);
  c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
  for (const q of [0.7, 0.5, 0.35]) {
    const url = c.toDataURL("image/jpeg", q);
    if (url.length < 780_000) return url;
  }
  throw new Error("That photo is too big");
}

function PhotoInput({ photo, setPhoto, label }: { photo: string | null; setPhoto: (v: string | null) => void; label: string }) {
  return (
    <div className="row wrap" style={{ justifyContent: "flex-start", gap: 8 }}>
      <label className="btn ghost sm" style={{ cursor: "pointer" }}>📷 {photo ? "Retake" : label}
        <input type="file" accept="image/*" capture="environment" hidden onChange={async (e) => { const f = e.target.files?.[0]; if (!f) return; try { setPhoto(await shrink(f)); } catch (err) { toast((err as Error).message, { kind: "err" }); } }} />
      </label>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {photo && <img src={photo} alt="" style={{ height: 56, borderRadius: 8 }} />}
      {photo && <button type="button" className="btn ghost sm" onClick={() => setPhoto(null)}>Remove</button>}
    </div>
  );
}

async function post(endpoint: string, body: Record<string, unknown>) {
  const r = await fetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error ?? "Something went wrong");
  return d;
}

/** Snap it, tag it, send it. */
export function FixReport({ endpoint, locations, fixedLocation, askName = false, priorities }: { endpoint: string; locations?: { id: string; name: string }[]; fixedLocation?: string; askName?: boolean; priorities: [string, string][] }) {
  const router = useRouter();
  const [photo, setPhoto] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  if (sent && askName) return <div className="notice">Thanks! The team has it. <button className="btn ghost sm" onClick={() => setSent(false)}>Report something else</button></div>;
  return (
    <form className="panel stack" onSubmit={async (e) => {
      e.preventDefault();
      const f = new FormData(e.currentTarget), form = e.currentTarget;
      setBusy(true);
      try {
        const d = await post(endpoint, { action: "report", ...Object.fromEntries(f), photo });
        toast(d.message ?? "Reported", { kind: "ok" });
        form.reset(); setPhoto(null); setSent(true); router.refresh();
      } catch (err) { toast((err as Error).message, { kind: "err" }); } finally { setBusy(false); }
    }}>
      <h3>Report a problem</h3>
      <PhotoInput photo={photo} setPhoto={setPhoto} label="Take a photo" />
      <label className="field">What&apos;s wrong?<input name="title" required maxLength={120} placeholder="e.g. Tap dripping, light out, door sticking" /></label>
      {fixedLocation ? <span className="muted small">Where: {fixedLocation}</span> : locations && locations.length > 0 && <label className="field">Where<select name="locationId"><option value="">Choose…</option>{locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></label>}
      <div className="reasons" role="radiogroup" aria-label="Priority">
        {priorities.map(([k, label], i) => <label key={k} className="reason"><input type="radio" name="priority" value={k} defaultChecked={i === 1} /> <span>{label}</span></label>)}
      </div>
      <label className="field">More detail (optional)<input name="note" maxLength={1000} /></label>
      {askName && <label className="field">Your name (optional)<input name="name" maxLength={60} /></label>}
      <button className="btn block" disabled={busy}>{busy ? "Sending…" : "Send"}</button>
    </form>
  );
}

/** Close a task: a note and an after photo (proof for inspections and services). */
export function FixDone({ endpoint, body, proof, label = "Done" }: { endpoint: string; body: Record<string, string>; proof?: boolean; label?: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [photo, setPhoto] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  if (!open) return <button className="btn sm" onClick={() => setOpen(true)}>{label}</button>;
  return (
    <div className="stack" style={{ gap: 6, minWidth: 220 }}>
      <PhotoInput photo={photo} setPhoto={setPhoto} label="After photo" />
      <input value={note} onChange={(e) => setNote(e.target.value)} placeholder={proof ? "Proof: certificate no., who did it" : "What was done (optional)"} />
      <div className="row" style={{ gap: 6 }}>
        <button className="btn sm" disabled={busy} onClick={async () => {
          setBusy(true);
          try { const d = await post(endpoint, { ...body, note, photo }); toast(d.message ?? "Done", { kind: "ok" }); setOpen(false); router.refresh(); }
          catch (err) { toast((err as Error).message, { kind: "err" }); } finally { setBusy(false); }
        }}>{busy ? "Saving…" : "Mark done"}</button>
        <button className="btn ghost sm" onClick={() => setOpen(false)}>Cancel</button>
      </div>
    </div>
  );
}

/** Copies a fresh contractor link to the clipboard. */
export function ContractorLink({ id, contractor }: { id: string; contractor: string }) {
  const [busy, setBusy] = useState(false);
  return (
    <button className="btn ghost sm" disabled={busy} onClick={async () => {
      const name = prompt("Contractor's name or company", contractor || "");
      if (!name) return;
      setBusy(true);
      try {
        const d = await post("/api/staff/fix", { action: "link", id, contractor: name });
        await navigator.clipboard?.writeText(d.url).catch(() => {});
        prompt("Link copied: send it to the contractor (works 14 days, until done)", d.url);
      } catch (err) { toast((err as Error).message, { kind: "err" }); } finally { setBusy(false); }
    }}>Send to contractor</button>
  );
}
