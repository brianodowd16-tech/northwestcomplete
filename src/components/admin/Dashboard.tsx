"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { formatSlot, formatTime, getAppointmentType } from "@/lib/booking";
import { STAGES, scoreBand, type StageId } from "@/lib/pipeline";

type Lead = {
  id: string; email: string; name: string; phone: string; town: string; stage: StageId; score: number;
  priority: string; source: string; project: string; consultation: string; message: string; valueCents: number;
  createdAt: string; updatedAt: string; nextBooking?: string | null; lastActivity?: string;
};
type Booking = { id: string; leadId: string; type: string; startsAt: string; endsAt: string; status: string; name: string; email: string; phone: string; address: string; notes: string };
type Stats = { newLeads7d: number; uncontacted: number; upcoming: number; next7d: number; openValueCents: number; won30dCents: number; winRate: number | null };
type Detail = { lead: Lead; bookings: Booking[]; events: { id: number; at: string; kind: string; detail: string; actor: string }[] };

const euro = (c: number) => new Intl.NumberFormat("en-IE", { style: "currency", currency: "EUR", maximumFractionDigits: 0 }).format(c / 100);
const ago = (iso?: string) => {
  if (!iso) return "";
  const m = Math.round((Date.now() - Date.parse(iso)) / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  return `${Math.round(h / 24)} d ago`;
};
const EVENT_LABEL: Record<string, string> = {
  "lead.created": "Enquiry received", "lead.updated": "Details updated", "booking.created": "Booked", "booking.rescheduled": "Rescheduled",
  "booking.cancelled": "Cancelled", "booking.completed": "Visit completed", "booking.no_show": "No-show", "booking.confirmed": "Re-confirmed",
  "stage.changed": "Stage", "value.changed": "Value", "email.sent": "Email sent", "email.skipped": "Email not sent (no email provider)",
  "automation.failed": "Automation failed", "order.paid": "Order paid", note: "Note",
};

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { ...init, headers: { "Content-Type": "application/json" }, cache: "no-store" });
  if (res.status === 401) {
    window.location.reload();
    throw new Error("Signed out");
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Request failed");
  return data as T;
}

export function Dashboard({ initialLead }: { initialLead?: string }) {
  const [data, setData] = useState<{ stats: Stats; leads: Lead[]; bookings: Booking[] } | null>(null);
  const [tab, setTab] = useState<"pipeline" | "bookings">("pipeline");
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<string | null>(initialLead ?? null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setData(await api("/api/admin/overview"));
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, []);

  useEffect(() => {
    load();
    const t = setInterval(load, 60_000);
    return () => clearInterval(t);
  }, [load]);

  const leads = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (data?.leads ?? []).filter((l) => !s || `${l.name} ${l.email} ${l.phone} ${l.town}`.toLowerCase().includes(s));
  }, [data, q]);

  if (!data) return <div className="adm-loading">{error ?? "Loading pipeline…"}</div>;
  const st = data.stats;

  return (
    <div className="adm">
      <div className="adm-top">
        <div className="adm-kpis">
          <Kpi label="New enquiries · 7 days" value={st.newLeads7d} />
          <Kpi label="Waiting for first contact" value={st.uncontacted} alert={st.uncontacted > 0} />
          <Kpi label="Visits · next 7 days" value={st.next7d} />
          <Kpi label="Open pipeline" value={euro(st.openValueCents)} />
          <Kpi label="Won · 30 days" value={euro(st.won30dCents)} />
          <Kpi label="Win rate" value={st.winRate == null ? "–" : `${st.winRate}%`} />
        </div>
        <div className="adm-bar">
          <div className="adm-tabs" role="tablist">
            <button role="tab" aria-selected={tab === "pipeline"} onClick={() => setTab("pipeline")}>Pipeline</button>
            <button role="tab" aria-selected={tab === "bookings"} onClick={() => setTab("bookings")}>Bookings</button>
          </div>
          <input className="adm-search" placeholder="Search name, email, phone…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search leads" />
          <a className="btn btn--outline btn--sm" href="/api/admin/export">Export CSV</a>
          <button className="btn btn--outline btn--sm" onClick={async () => { await fetch("/api/admin/session", { method: "DELETE" }); window.location.reload(); }}>Sign out</button>
        </div>
      </div>

      {tab === "pipeline" ? (
        <div className="board">
          {STAGES.map((s) => {
            const col = leads.filter((l) => l.stage === s.id).sort((a, b) => b.score - a.score || Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
            const value = col.reduce((t, l) => t + l.valueCents, 0);
            return (
              <section key={s.id} className="board__col" aria-label={s.label}>
                <header>
                  <strong>{s.label}</strong>
                  <span>{col.length}{value ? ` · ${euro(value)}` : ""}</span>
                </header>
                <div className="board__cards">
                  {col.map((l) => (
                    <button key={l.id} className="lead-card" onClick={() => setOpen(l.id)}>
                      <span className="lead-card__top">
                        <strong>{l.name}</strong>
                        <span className={`heat heat--${scoreBand(l.score)}`}>{scoreBand(l.score)}</span>
                      </span>
                      <span className="lead-card__meta">{l.source}{l.town ? ` · ${l.town}` : ""}</span>
                      {l.nextBooking && <span className="lead-card__next">📅 {formatSlot(l.nextBooking, { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}</span>}
                      <span className="lead-card__meta">{l.valueCents ? `${euro(l.valueCents)} · ` : ""}{ago(l.lastActivity)}</span>
                    </button>
                  ))}
                  {!col.length && <p className="board__empty">{s.hint}</p>}
                </div>
              </section>
            );
          })}
        </div>
      ) : (
        <Bookings bookings={data.bookings} onOpen={setOpen} onChange={load} />
      )}

      {open && <LeadDrawer id={open} onClose={() => setOpen(null)} onChange={load} />}
    </div>
  );
}

function Kpi({ label, value, alert }: { label: string; value: string | number; alert?: boolean }) {
  return (
    <div className={`kpi${alert ? " kpi--alert" : ""}`}>
      <strong>{value}</strong>
      <span>{label}</span>
    </div>
  );
}

function Bookings({ bookings, onOpen, onChange }: { bookings: Booking[]; onOpen: (id: string) => void; onChange: () => void }) {
  const days = useMemo(() => {
    const map = new Map<string, Booking[]>();
    for (const b of bookings) {
      const key = formatSlot(b.startsAt, { weekday: "long", day: "numeric", month: "long" });
      map.set(key, [...(map.get(key) ?? []), b]);
    }
    return [...map.entries()];
  }, [bookings]);

  async function set(b: Booking, status: string) {
    await api(`/api/admin/bookings/${b.id}`, { method: "PATCH", body: JSON.stringify({ status }) });
    onChange();
  }

  if (!days.length) return <p className="adm-empty">No bookings in the next three weeks yet. Share <strong>/book</strong> to start filling the diary.</p>;
  return (
    <div className="agenda">
      {days.map(([day, list]) => (
        <section key={day}>
          <h3>{day}</h3>
          {list.map((b) => {
            const t = getAppointmentType(b.type);
            const past = Date.parse(b.startsAt) < Date.now();
            return (
              <div key={b.id} className={`agenda__row is-${b.status}`}>
                <span className="agenda__time">{formatTime(b.startsAt)}–{formatTime(b.endsAt)}</span>
                <button className="agenda__who" onClick={() => onOpen(b.leadId)}>
                  <strong>{b.name}</strong>
                  <span>{t?.short}{b.address ? ` · ${b.address}` : ""}{b.notes ? ` · “${b.notes}”` : ""}</span>
                </button>
                <span className={`pill pill--${b.status}`}>{b.status.replace("_", "-")}</span>
                <span className="agenda__actions">
                  {b.status === "confirmed" && past && <button onClick={() => set(b, "completed")}>Done</button>}
                  {b.status === "confirmed" && past && <button onClick={() => set(b, "no_show")}>No-show</button>}
                  {b.status === "confirmed" && !past && <a href={`mailto:${b.email}`}>Email</a>}
                  {b.status === "confirmed" && !past && <button onClick={() => { if (window.confirm?.("Cancel this booking and email the customer?") !== false) set(b, "cancelled"); }}>Cancel</button>}
                </span>
              </div>
            );
          })}
        </section>
      ))}
    </div>
  );
}

function LeadDrawer({ id, onClose, onChange }: { id: string; onClose: () => void; onChange: () => void }) {
  const [d, setD] = useState<Detail | null>(null);
  const [note, setNote] = useState("");
  const [value, setValue] = useState("");
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    api<Detail>(`/api/admin/leads/${id}`).then((x) => { setD(x); setValue(x.lead.valueCents ? String(x.lead.valueCents / 100) : ""); }).catch((e) => setErr(e.message));
  }, [id]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  async function patch(body: object) {
    try {
      const x = await api<Detail>(`/api/admin/leads/${id}`, { method: "PATCH", body: JSON.stringify(body) });
      setD(x);
      onChange();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  }

  return (
    <div className="drawer" role="dialog" aria-modal="true" aria-label="Lead details">
      <div className="drawer__scrim" onClick={onClose} />
      <aside className="drawer__panel">
        <button className="drawer__close" onClick={onClose} aria-label="Close">×</button>
        {!d ? (
          <p>{err ?? "Loading…"}</p>
        ) : (
          <>
            <h2>{d.lead.name}</h2>
            <p className="drawer__contact">
              <a href={`mailto:${d.lead.email}`}>{d.lead.email}</a>
              {d.lead.phone && <> · <a href={`tel:${d.lead.phone.replace(/\s/g, "")}`}>{d.lead.phone}</a></>}
              {d.lead.town && <> · {d.lead.town}</>}
            </p>
            {err && <p className="alert alert--error">{err}</p>}

            <div className="drawer__grid">
              <label>Stage
                <select value={d.lead.stage} onChange={(e) => patch({ stage: e.target.value })}>
                  {STAGES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
                </select>
              </label>
              <label>Value (€)
                <input inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} onBlur={() => { const n = Math.round(Number(value || 0) * 100); if (Number.isFinite(n) && n !== d.lead.valueCents) patch({ valueCents: n }); }} />
              </label>
              <div className="drawer__score"><span className={`heat heat--${scoreBand(d.lead.score)}`}>{scoreBand(d.lead.score)}</span> score {d.lead.score} · {d.lead.priority} priority · {d.lead.source}</div>
            </div>

            <div className="drawer__quick">
              {d.lead.stage === "new" && <button className="btn btn--dark btn--sm" onClick={() => patch({ stage: "contacted" })}>Mark contacted</button>}
              {(d.lead.stage === "visited" || d.lead.stage === "booked") && <button className="btn btn--dark btn--sm" onClick={() => patch({ stage: "quoted" })}>Quote sent</button>}
              {d.lead.stage !== "won" && <button className="btn btn--outline btn--sm" onClick={() => patch({ stage: "won" })}>Won</button>}
              {d.lead.stage !== "lost" && <button className="btn btn--outline btn--sm" onClick={() => patch({ stage: "lost" })}>Lost</button>}
              <a className="btn btn--outline btn--sm" href={`mailto:${d.lead.email}?subject=${encodeURIComponent("Your fireplace project · O'Dowd's")}`}>Email</a>
            </div>

            {(d.lead.consultation || d.lead.message) && (
              <section className="drawer__sec">
                <h3>What they told us</h3>
                {d.lead.consultation && <p>{d.lead.consultation}</p>}
                {d.lead.message && <p>“{d.lead.message}”</p>}
              </section>
            )}

            {d.bookings.length > 0 && (
              <section className="drawer__sec">
                <h3>Bookings</h3>
                {d.bookings.map((b) => (
                  <p key={b.id}><span className={`pill pill--${b.status}`}>{b.status}</span> {getAppointmentType(b.type)?.short}, {formatSlot(b.startsAt)}</p>
                ))}
              </section>
            )}

            <section className="drawer__sec">
              <h3>Add a note</h3>
              <form onSubmit={(e) => { e.preventDefault(); if (note.trim()) { patch({ note }); setNote(""); } }} className="drawer__note">
                <textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder="Call notes, quote details, next steps…" rows={3} />
                <button className="btn btn--dark btn--sm" disabled={!note.trim()}>Save note</button>
              </form>
            </section>

            <section className="drawer__sec">
              <h3>Timeline</h3>
              <ol className="timeline">
                {d.events.map((e) => (
                  <li key={e.id} className={`tl-${e.kind.replace(".", "-")}`}>
                    <span>{EVENT_LABEL[e.kind] ?? e.kind}{e.actor !== "system" ? ` · ${e.actor}` : ""}</span>
                    {e.detail && <p>{e.detail.replace(/\d{4}-\d{2}-\d{2}T[\d:.]+Z/g, (m) => formatSlot(m, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }))}</p>}
                    <time>{new Date(e.at).toLocaleString("en-IE", { dateStyle: "medium", timeStyle: "short" })}</time>
                  </li>
                ))}
              </ol>
            </section>
          </>
        )}
      </aside>
    </div>
  );
}
