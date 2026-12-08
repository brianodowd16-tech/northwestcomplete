"use client";

import Link from "next/link";
import { useState } from "react";
import { formatSlot, getAppointmentType } from "@/lib/booking";
import { SlotPicker } from "./BookingFlow";
import { Icon } from "./Icon";

type Props = { id: string; token: string; type: string; startsAt: string; status: string; where: string; googleUrl: string };

export function ManageBooking(p: Props) {
  const type = getAppointmentType(p.type)!;
  const [startsAt, setStartsAt] = useState(p.startsAt);
  const [status, setStatus] = useState(p.status);
  const [mode, setMode] = useState<"view" | "reschedule" | "cancel">("view");
  const [pick, setPick] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const live = status === "confirmed" && Date.parse(startsAt) > Date.now();

  async function act(body: object) {
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch(`/api/bookings/${p.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ t: p.token, ...body }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Something went wrong.");
      return data;
    } catch (err) {
      setMsg({ kind: "error", text: err instanceof Error ? err.message : String(err) });
      return null;
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="panel manage">
      {msg && <p className={`alert alert--${msg.kind}`} role="status">{msg.text}</p>}
      <dl className="dl">
        <div><dt>Appointment</dt><dd>{type.name} · {type.minutes} minutes</dd></div>
        <div><dt>When</dt><dd className={status === "cancelled" ? "struck" : ""}><strong>{formatSlot(startsAt)}</strong></dd></div>
        <div><dt>Where</dt><dd>{p.where}</dd></div>
        <div><dt>Status</dt><dd><span className={`pill pill--${status}`}>{status === "confirmed" ? "Confirmed" : status === "cancelled" ? "Cancelled" : status === "completed" ? "Completed" : status}</span></dd></div>
      </dl>

      {live && mode === "view" && (
        <div className="booking-done__actions" style={{ marginTop: 24 }}>
          <a className="btn btn--dark btn--sm" href={p.googleUrl} target="_blank" rel="noopener"><Icon name="calendar" size={16} /> Add to Google Calendar</a>
          <a className="btn btn--outline btn--sm" href={`/api/bookings/${p.id}/ics?t=${p.token}`}>Apple / Outlook (.ics)</a>
          <button type="button" className="btn btn--outline btn--sm" onClick={() => setMode("reschedule")}>Reschedule</button>
          <button type="button" className="btn btn--outline btn--sm" onClick={() => setMode("cancel")}>Cancel</button>
        </div>
      )}

      {live && mode === "reschedule" && (
        <div style={{ marginTop: 24 }}>
          <h3>Choose a new time</h3>
          <SlotPicker type={type} value={pick} onChange={setPick} />
          <div className="booking-done__actions" style={{ marginTop: 16 }}>
            <button
              type="button"
              className="btn btn--primary btn--sm"
              disabled={!pick || busy}
              onClick={async () => {
                const r = await act({ action: "reschedule", startsAt: pick });
                if (r) {
                  setStartsAt(r.startsAt);
                  setMode("view");
                  setPick(null);
                  setMsg({ kind: "ok", text: `Moved to ${r.when}. We've emailed you an updated invite.` });
                }
              }}
            >
              {pick ? `Move to ${formatSlot(pick, { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}` : "Pick a time"}
            </button>
            <button type="button" className="btn btn--outline btn--sm" onClick={() => setMode("view")}>Keep current time</button>
          </div>
        </div>
      )}

      {live && mode === "cancel" && (
        <div className="confirm-box">
          <p><strong>Cancel this appointment?</strong> You can book again at any time.</p>
          <div className="booking-done__actions">
            <button
              type="button"
              className="btn btn--dark btn--sm"
              disabled={busy}
              onClick={async () => {
                const r = await act({ action: "cancel" });
                if (r) {
                  setStatus("cancelled");
                  setMode("view");
                  setMsg({ kind: "ok", text: "Your appointment is cancelled. We've emailed you a confirmation." });
                }
              }}
            >
              Yes, cancel it
            </button>
            <button type="button" className="btn btn--outline btn--sm" onClick={() => setMode("view")}>No, keep it</button>
          </div>
        </div>
      )}

      {!live && (
        <p style={{ marginTop: 24 }}>
          <Link className="btn btn--primary btn--sm" href={`/book?type=${type.id}`}>Book a new time</Link>
        </p>
      )}
    </div>
  );
}
