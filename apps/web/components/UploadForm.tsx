"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "./Toasts";

/**
 * Like ActionForm, but a file input named "file" is sent as a data URL (with its name) so PDFs and photos
 * can go into an employee file or a function sheet. Checkboxes named in `multi` are sent as arrays.
 */
export function UploadForm({ endpoint, action, children, className = "panel stack", okText = "Saved", reset = true, multi = [] }: { endpoint: string; action: string; children: React.ReactNode; className?: string; okText?: string; reset?: boolean; multi?: string[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <form className={className} aria-busy={busy} onSubmit={async (e) => {
      e.preventDefault();
      const form = e.currentTarget, fd = new FormData(form), body: Record<string, unknown> = { action };
      for (const [k, v] of fd) {
        if (v instanceof File) {
          if (!v.size) continue;
          if (v.size > 5 * 1024 * 1024) return toast("That file is over 5 MB", { kind: "err" });
          body.file = await new Promise<string>((res) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.readAsDataURL(v); });
          body.fileName = v.name;
        } else if (multi.includes(k)) body[k] = [...((body[k] as string[]) ?? []), v];
        else body[k] = v;
      }
      setBusy(true);
      try {
        const r = await fetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
        const d = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(d.error ?? "Something went wrong");
        toast(d.message ?? okText, { kind: "ok" });
        if (reset) form.reset();
        router.refresh();
      } catch (err) { toast((err as Error).message, { kind: "err" }); } finally { setBusy(false); }
    }}>
      <fieldset disabled={busy} style={{ border: 0, padding: 0, margin: 0, minWidth: 0, display: "contents" }}>{children}</fieldset>
    </form>
  );
}
