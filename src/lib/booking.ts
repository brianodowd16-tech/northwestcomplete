/**
 * Self-service booking rules: what can be booked, when, and how many at once.
 * Pure functions, shared by the browser (slot picker) and the server (which
 * recomputes availability before accepting any booking).
 *
 * ⚠ Opening hours and closed dates below are starting values. Confirm them
 * against the showroom's real hours before launch.
 */

export const TIMEZONE = "Europe/Dublin";

export type AppointmentTypeId = "showroom" | "survey" | "video" | "service";

export type AppointmentType = {
  id: AppointmentTypeId;
  name: string;
  short: string;
  description: string;
  minutes: number;
  /** How many of this appointment can overlap (staff / bays available). */
  capacity: number;
  /** Minimum notice before the start time. */
  noticeHours: number;
  location: "showroom" | "home" | "video";
  /** Weekdays offered (0 = Sunday). Defaults to every open day. */
  days?: number[];
  needsAddress?: boolean;
};

export const APPOINTMENT_TYPES: AppointmentType[] = [
  {
    id: "showroom",
    name: "Showroom consultation",
    short: "Showroom visit",
    description: "See fires burning side by side and plan your project with a specialist.",
    minutes: 60,
    capacity: 2,
    noticeHours: 3,
    location: "showroom",
  },
  {
    id: "survey",
    name: "Home survey",
    short: "Home survey",
    description: "We visit to measure up and check the chimney, flue, hearth and ventilation.",
    minutes: 90,
    capacity: 1,
    noticeHours: 48,
    location: "home",
    days: [1, 2, 3, 4, 5],
    needsAddress: true,
  },
  {
    id: "video",
    name: "Video consultation",
    short: "Video call",
    description: "A 30-minute video call to talk through options without leaving home.",
    minutes: 30,
    capacity: 1,
    noticeHours: 3,
    location: "video",
  },
  {
    id: "service",
    name: "Servicing & parts drop-off",
    short: "Servicing drop-off",
    description: "Bring in your stove door, glass or worn part and we'll assess it on the spot.",
    minutes: 30,
    capacity: 2,
    noticeHours: 2,
    location: "showroom",
  },
];

export const getAppointmentType = (id: string) => APPOINTMENT_TYPES.find((t) => t.id === id);

/** Opening hours by weekday (0 = Sunday), local time. */
export const OPENING_HOURS: Record<number, [string, string][]> = {
  0: [],
  1: [["09:30", "17:30"]],
  2: [["09:30", "17:30"]],
  3: [["09:30", "17:30"]],
  4: [["09:30", "17:30"]],
  5: [["09:30", "17:30"]],
  6: [["10:00", "16:00"]],
};

/** Dates the showroom is closed (YYYY-MM-DD, local). */
export const CLOSED_DATES = new Set([
  "2026-12-25", "2026-12-26", "2026-12-27", "2027-01-01",
  "2027-02-01", "2027-03-17", "2027-03-29", "2027-05-03", "2027-06-07", "2027-08-02", "2027-10-25",
  "2027-12-25", "2027-12-26", "2027-12-27", "2027-12-28", "2028-01-01",
]);

export const SLOT_STEP_MINUTES = 30;
export const MAX_DAYS_AHEAD = 60;

/* ---------- time zone helpers (no dependencies, DST-safe) ---------- */

const partsFormatter = new Intl.DateTimeFormat("en-GB", {
  timeZone: TIMEZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
  weekday: "short",
});

const WEEKDAYS: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

/** Local date/time in Ireland for an instant. */
export function localParts(d: Date) {
  const p = Object.fromEntries(partsFormatter.formatToParts(d).map((x) => [x.type, x.value]));
  return {
    date: `${p.year}-${p.month}-${p.day}`,
    time: `${p.hour}:${p.minute}`,
    weekday: WEEKDAYS[p.weekday as string],
    offsetMs: Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - Math.floor(d.getTime() / 1000) * 1000,
  };
}

/** The instant for a local Irish date + time ("2027-03-28", "10:00"). */
export function zonedTime(date: string, time: string): Date {
  const [y, m, d] = date.split("-").map(Number);
  const [hh, mm] = time.split(":").map(Number);
  const guess = Date.UTC(y, m - 1, d, hh, mm);
  let t = guess - localParts(new Date(guess)).offsetMs;
  t = guess - localParts(new Date(t)).offsetMs; // second pass settles DST edges
  return new Date(t);
}

export function addDays(date: string, n: number): string {
  const [y, m, d] = date.split("-").map(Number);
  const x = new Date(Date.UTC(y, m - 1, d + n));
  return x.toISOString().slice(0, 10);
}

const toMinutes = (t: string) => +t.slice(0, 2) * 60 + +t.slice(3, 5);
const fromMinutes = (n: number) => `${String(Math.floor(n / 60)).padStart(2, "0")}:${String(n % 60).padStart(2, "0")}`;

/* ---------- availability ---------- */

export type Busy = { type: string; startsAt: string; endsAt: string };

const overlaps = (aStart: number, aEnd: number, bStart: number, bEnd: number) => aStart < bEnd && bStart < aEnd;

/** Start times (ISO) still bookable for one appointment type on one local date. */
export function slotsForDay(type: AppointmentType, date: string, busy: Busy[], now: Date = new Date()): string[] {
  const weekday = new Date(`${date}T12:00:00Z`).getUTCDay();
  if (CLOSED_DATES.has(date)) return [];
  if (type.days && !type.days.includes(weekday)) return [];
  const earliest = now.getTime() + type.noticeHours * 3600_000;
  const latest = now.getTime() + MAX_DAYS_AHEAD * 86400_000;
  const sameType = busy
    .filter((b) => b.type === type.id)
    .map((b) => [Date.parse(b.startsAt), Date.parse(b.endsAt)] as const);

  const out: string[] = [];
  for (const [open, close] of OPENING_HOURS[weekday] ?? []) {
    for (let m = toMinutes(open); m + type.minutes <= toMinutes(close); m += SLOT_STEP_MINUTES) {
      const start = zonedTime(date, fromMinutes(m)).getTime();
      const end = start + type.minutes * 60_000;
      if (start < earliest || start > latest) continue;
      const taken = sameType.filter(([s, e]) => overlaps(start, end, s, e)).length;
      if (taken < type.capacity) out.push(new Date(start).toISOString());
    }
  }
  return out;
}

export type DayAvailability = { date: string; slots: string[] };

/** Availability for `days` consecutive local dates starting at `from`. */
export function availability(type: AppointmentType, from: string, days: number, busy: Busy[], now: Date = new Date()): DayAvailability[] {
  return Array.from({ length: days }, (_, i) => {
    const date = addDays(from, i);
    return { date, slots: slotsForDay(type, date, busy, now) };
  });
}

export function isBookable(type: AppointmentType, startsAt: string, busy: Busy[], now: Date = new Date()): boolean {
  const { date } = localParts(new Date(startsAt));
  return slotsForDay(type, date, busy, now).includes(new Date(startsAt).toISOString());
}

export const endFor = (type: AppointmentType, startsAt: string) => new Date(Date.parse(startsAt) + type.minutes * 60_000).toISOString();

/* ---------- display ---------- */

export function formatSlot(iso: string, opts: Intl.DateTimeFormatOptions = { weekday: "long", day: "numeric", month: "long", hour: "numeric", minute: "2-digit" }) {
  return new Intl.DateTimeFormat("en-IE", { timeZone: TIMEZONE, ...opts }).format(new Date(iso));
}

export const formatTime = (iso: string) => formatSlot(iso, { hour: "numeric", minute: "2-digit" });

/* ---------- calendar files ---------- */

const icsDate = (iso: string) => iso.replace(/[-:]/g, "").replace(/\.\d{3}/, "");
const icsText = (s: string) => s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");

export type CalendarEvent = { uid: string; startsAt: string; endsAt: string; title: string; description: string; location: string; url?: string; cancelled?: boolean };

export function buildIcs(e: CalendarEvent): string {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//O'Dowd's Fireplaces & Stoves//Bookings//EN",
    "CALSCALE:GREGORIAN",
    `METHOD:${e.cancelled ? "CANCEL" : "PUBLISH"}`,
    "BEGIN:VEVENT",
    `UID:${e.uid}@odowdscarrick.com`,
    `DTSTAMP:${icsDate(new Date().toISOString())}`,
    `DTSTART:${icsDate(e.startsAt)}`,
    `DTEND:${icsDate(e.endsAt)}`,
    `SUMMARY:${icsText(e.title)}`,
    `DESCRIPTION:${icsText(e.description)}`,
    `LOCATION:${icsText(e.location)}`,
    ...(e.url ? [`URL:${e.url}`] : []),
    `STATUS:${e.cancelled ? "CANCELLED" : "CONFIRMED"}`,
    "BEGIN:VALARM",
    "TRIGGER:-PT2H",
    "ACTION:DISPLAY",
    `DESCRIPTION:${icsText(e.title)}`,
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  return lines.join("\r\n") + "\r\n";
}

export function googleCalendarUrl(e: CalendarEvent): string {
  const q = new URLSearchParams({
    action: "TEMPLATE",
    text: e.title,
    dates: `${icsDate(e.startsAt)}/${icsDate(e.endsAt)}`,
    details: e.description,
    location: e.location,
  });
  return `https://calendar.google.com/calendar/render?${q}`;
}
