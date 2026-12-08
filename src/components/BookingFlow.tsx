"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { APPOINTMENT_TYPES, TIMEZONE, formatSlot, formatTime, getAppointmentType, type AppointmentType, type DayAvailability } from "@/lib/booking";
import { Icon, type IconName } from "./Icon";

const TYPE_ICON: Record<string, IconName> = { showroom: "store", survey: "pin", video: "chat", service: "wrench" };
const DETAILS_KEY = "odowds-details-v1";

type Context = { consultation?: string; project?: string; priority?: "high" | "normal" | "low"; source?: string };
type Confirmed = { id: string; when: string; startsAt: string; manageUrl: string; googleUrl: string; type: string };

const dayLabel = (date: string) => {
  const d = new Date(`${date}T12:00:00Z`);
  return {
    dow: new Intl.DateTimeFormat("en-IE", { weekday: "short", timeZone: "UTC" }).format(d),
    day: d.getUTCDate(),
    month: new Intl.DateTimeFormat("en-IE", { month: "short", timeZone: "UTC" }).format(d),
  };
};

/* ---------- slot picker (shared with rescheduling) ---------- */

export function SlotPicker({ type, value, onChange }: { type: AppointmentType; value: string | null; onChange: (iso: string) => void }) {
  const [days, setDays] = useState<DayAvailability[] | null>(null);
  const [offset, setOffset] = useState(0);
  const [date, setDate] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    setDays(null);
    const today = new Date();
    today.setUTCDate(today.getUTCDate() + offset);
    const from = new Intl.DateTimeFormat("en-CA", { timeZone: TIMEZONE }).format(today);
    try {
      const res = await fetch(`/api/availability?type=${type.id}&from=${from}&days=14`, { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Couldn't load times.");
      setDays(data.days);
      const first = (data.days as DayAvailability[]).find((d) => d.slots.length);
      setDate((cur) => (cur && data.days.some((d: DayAvailability) => d.date === cur && d.slots.length) ? cur : first?.date ?? null));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setDays([]);
    }
  }, [type.id, offset]);

  useEffect(() => {
    load();
  }, [load]);

  const selected = days?.find((d) => d.date === date);
  const groups = useMemo(() => {
    const slots = selected?.slots ?? [];
    const hour = (s: string) => Number(formatSlot(s, { hour: "numeric", hourCycle: "h23" }));
    return [
      { label: "Morning", slots: slots.filter((s) => hour(s) < 12) },
      { label: "Afternoon", slots: slots.filter((s) => hour(s) >= 12) },
    ].filter((g) => g.slots.length);
  }, [selected]);

  if (error) {
    return (
      <p className="alert alert--error" role="alert">
        {error} <button type="button" className="text-btn" onClick={load}>Try again</button>
      </p>
    );
  }
  if (!days) return <div className="slots-skeleton" aria-busy="true" aria-label="Loading available times" />;

  const anyFree = days.some((d) => d.slots.length);
  return (
    <div className="picker">
      <div className="picker__nav">
        <button type="button" className="icon-btn" disabled={offset === 0} onClick={() => setOffset((o) => Math.max(0, o - 14))} aria-label="Earlier dates">‹</button>
        <div className="dates" role="listbox" aria-label="Choose a date">
          {days.map((d) => {
            const l = dayLabel(d.date);
            const free = d.slots.length > 0;
            return (
              <button
                key={d.date}
                type="button"
                role="option"
                aria-selected={d.date === date}
                className="date-chip"
                disabled={!free}
                onClick={() => setDate(d.date)}
              >
                <span>{l.dow}</span>
                <strong>{l.day}</strong>
                <span>{l.month}</span>
              </button>
            );
          })}
        </div>
        <button type="button" className="icon-btn" disabled={offset >= 42} onClick={() => setOffset((o) => o + 14)} aria-label="Later dates">›</button>
      </div>
      {!anyFree && <p className="muted">No times free in these two weeks. Try later dates.</p>}
      {groups.map((g) => (
        <div key={g.label} className="times">
          <span className="times__label">{g.label}</span>
          <div className="times__grid" role="listbox" aria-label={`${g.label} times`}>
            {g.slots.map((s) => (
              <button key={s} type="button" role="option" aria-selected={s === value} className="time-chip" onClick={() => onChange(s)}>
                {formatTime(s)}
              </button>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

/* ---------- full booking flow ---------- */

export function BookingFlow({ initialType, context, compact }: { initialType?: string; context?: Context; compact?: boolean }) {
  const [type, setType] = useState<AppointmentType | null>(getAppointmentType(initialType ?? "") ?? null);
  const [slot, setSlot] = useState<string | null>(null);
  const [details, setDetails] = useState({ name: "", email: "", phone: "", address: "", notes: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<Confirmed | null>(null);
  const [pickerKey, setPickerKey] = useState(0);

  // Returning customers don't retype their details.
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(DETAILS_KEY) || "null");
      if (saved) setDetails((d) => ({ ...d, name: saved.name ?? "", email: saved.email ?? "", phone: saved.phone ?? "", address: saved.address ?? "" }));
    } catch {}
  }, []);

  async function quickest(t: AppointmentType) {
    setType(t);
    setSlot(null);
    const from = new Intl.DateTimeFormat("en-CA", { timeZone: TIMEZONE }).format(new Date());
    try {
      const res = await fetch(`/api/availability?type=${t.id}&from=${from}&days=21`, { cache: "no-store" });
      const data = await res.json();
      const first = (data.days as DayAvailability[] | undefined)?.find((d) => d.slots.length)?.slots[0];
      if (first) setSlot(first);
    } catch {}
  }

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!type || !slot) return;
    setBusy(true);
    setError(null);
    const company = String(new FormData(e.currentTarget).get("company") ?? "");
    try {
      const res = await fetch("/api/bookings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: type.id, startsAt: slot, ...details, ...context, source: context?.source ?? "booking", company }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 409) {
        setSlot(null);
        setPickerKey((k) => k + 1);
        throw new Error(data.error);
      }
      if (!res.ok) throw new Error(data.error || "We couldn't make the booking. Please try again.");
      try {
        localStorage.setItem(DETAILS_KEY, JSON.stringify({ name: details.name, email: details.email, phone: details.phone, address: details.address }));
      } catch {}
      setDone({ id: data.booking.id, when: data.booking.when, startsAt: data.booking.startsAt, manageUrl: data.manageUrl, googleUrl: data.googleUrl, type: type.id });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    const t = getAppointmentType(done.type)!;
    const manage = new URL(done.manageUrl);
    const icsHref = `/api/bookings/${done.id}/ics${manage.search}`;
    return (
      <div className={`booking-done${compact ? " is-compact" : ""}`} role="status">
        <div className="booking-done__tick"><Icon name="check" size={28} /></div>
        <h3>You&apos;re booked in</h3>
        <p className="lead">
          {t.name}, <strong>{done.when}</strong>. A confirmation with a calendar invite is on its way to {details.email}.
        </p>
        <div className="booking-done__actions">
          <a className="btn btn--dark btn--sm" href={done.googleUrl} target="_blank" rel="noopener"><Icon name="calendar" size={16} /> Google Calendar</a>
          <a className="btn btn--outline btn--sm" href={icsHref}>Apple / Outlook (.ics)</a>
          <Link className="btn btn--outline btn--sm" href={`${manage.pathname}${manage.search}`}>Reschedule or cancel</Link>
        </div>
      </div>
    );
  }

  return (
    <div className={`booking${compact ? " is-compact" : ""}`}>
      {/* 1. What */}
      <section className="booking__step">
        <header className="booking__head">
          <span className="booking__num">1</span>
          <h3>What would you like to book?</h3>
          {type && <button type="button" className="text-btn" onClick={() => { setType(null); setSlot(null); }}>Change</button>}
        </header>
        {type ? (
          <p className="booking__chosen"><Icon name={TYPE_ICON[type.id]} /> <strong>{type.name}</strong> · {type.minutes} min</p>
        ) : (
          <div className="type-grid">
            {APPOINTMENT_TYPES.map((t) => (
              <div key={t.id} className="type-card">
                <button type="button" className="type-card__main" onClick={() => { setType(t); setSlot(null); }}>
                  <Icon name={TYPE_ICON[t.id]} size={22} />
                  <strong>{t.name}</strong>
                  <span>{t.description}</span>
                  <small>{t.minutes} minutes{t.location === "showroom" ? " · Carrick-on-Shannon" : t.location === "home" ? " · at your home" : " · online"}</small>
                </button>
                <button type="button" className="type-card__fast" onClick={() => quickest(t)}>Next available →</button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* 2. When */}
      {type && (
        <section className="booking__step">
          <header className="booking__head">
            <span className="booking__num">2</span>
            <h3>Pick a time</h3>
            {slot && <button type="button" className="text-btn" onClick={() => setSlot(null)}>Change</button>}
          </header>
          {slot ? (
            <p className="booking__chosen"><Icon name="calendar" /> <strong>{formatSlot(slot)}</strong></p>
          ) : (
            <SlotPicker key={`${type.id}-${pickerKey}`} type={type} value={slot} onChange={setSlot} />
          )}
        </section>
      )}

      {/* 3. Who */}
      {type && slot && (
        <section className="booking__step">
          <header className="booking__head">
            <span className="booking__num">3</span>
            <h3>Your details</h3>
          </header>
          <form onSubmit={submit} className="booking__form">
            {error && <p className="alert alert--error" role="alert">{error}</p>}
            <div className="row-2">
              <div className="field"><label htmlFor="bk-name">Name</label><input id="bk-name" autoComplete="name" required minLength={2} maxLength={80} value={details.name} onChange={(e) => setDetails({ ...details, name: e.target.value })} /></div>
              <div className="field"><label htmlFor="bk-email">Email</label><input id="bk-email" type="email" autoComplete="email" required maxLength={120} value={details.email} onChange={(e) => setDetails({ ...details, email: e.target.value })} /></div>
            </div>
            <div className="row-2">
              <div className="field"><label htmlFor="bk-phone">Mobile <span className="muted">(optional, for day-of updates)</span></label><input id="bk-phone" type="tel" autoComplete="tel" maxLength={30} value={details.phone} onChange={(e) => setDetails({ ...details, phone: e.target.value })} /></div>
              {type.needsAddress ? (
                <div className="field"><label htmlFor="bk-address">Address &amp; Eircode</label><input id="bk-address" autoComplete="street-address" required minLength={5} maxLength={200} value={details.address} onChange={(e) => setDetails({ ...details, address: e.target.value })} /></div>
              ) : (
                <div className="field"><label htmlFor="bk-notes">Anything we should know? <span className="muted">(optional)</span></label><input id="bk-notes" maxLength={1000} value={details.notes} onChange={(e) => setDetails({ ...details, notes: e.target.value })} placeholder="e.g. replacing an open fire" /></div>
              )}
            </div>
            <div className="hp" aria-hidden="true"><label htmlFor="bk-company">Company</label><input id="bk-company" name="company" tabIndex={-1} autoComplete="off" /></div>
            <button type="submit" className="btn btn--primary btn--block" disabled={busy}>
              {busy ? "Booking…" : `Confirm ${type.short.toLowerCase()} · ${formatSlot(slot, { weekday: "short", day: "numeric", month: "short" })} at ${formatTime(slot)}`}
            </button>
            <p className="secure"><Icon name="shield" size={14} /> Free, no obligation. Reschedule or cancel any time from your confirmation email.</p>
          </form>
        </section>
      )}
    </div>
  );
}
