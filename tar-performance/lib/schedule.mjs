// Bookable days and stored bookings.
import { BUSINESS } from './business.mjs';
import { CAPACITY, LEAD_DAYS, WINDOW_DAYS, findService } from './catalogue.mjs';

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const openWeekdays = new Set(BUSINESS.hours.flatMap(h => h.schema));

/** Today's date in Ireland as YYYY-MM-DD. */
export function todayInIreland(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Dublin' }).format(now);
}

const addDays = (iso, n) => {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

export const isOpen = iso =>
  openWeekdays.has(WEEKDAYS[new Date(`${iso}T12:00:00Z`).getUTCDay()]) && !BUSINESS.closedDates.includes(iso);

/** Open days a customer can currently book. */
export function bookableDays(now = new Date()) {
  const today = todayInIreland(now);
  const days = [];
  for (let i = LEAD_DAYS; i <= LEAD_DAYS + WINDOW_DAYS; i++) {
    const d = addDays(today, i);
    if (isOpen(d)) days.push(d);
  }
  return days;
}

export const dayLabel = iso =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-IE', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).replace(',', '');

// ---------- Order references: TAR-<SERVICE>-<YYYYMMDD>-<random> ----------
export function parseOrderId(orderId) {
  const m = /^TAR-([A-Z-]+)-(\d{4})(\d{2})(\d{2})-[A-Z0-9]+$/.exec(orderId || '');
  if (!m) return null;
  const service = findService(m[1].toLowerCase());
  return service ? { service, day: `${m[2]}-${m[3]}-${m[4]}` } : null;
}

// ---------- Storage: Netlify Blobs on Netlify, in memory elsewhere (local preview, tests) ----------
let memory;
function memoryStore() {
  const map = new Map();
  return {
    async get(key) { return map.has(key) ? structuredClone(map.get(key)) : null; },
    async setJSON(key, value) { map.set(key, structuredClone(value)); },
    async list({ prefix }) { return { blobs: [...map.keys()].filter(k => k.startsWith(prefix)).map(key => ({ key })) }; },
  };
}

export async function bookingStore() {
  try {
    const { getStore } = await import('@netlify/blobs');
    return getStore({ name: 'bookings', consistency: 'strong' });
  } catch {
    memory ||= memoryStore();
    return memory;
  }
}

// One blob per booking, so simultaneous payments never overwrite each other.
const key = (group, day, orderId) => `b/${group}/${day}/${orderId}`;

/** Number of paid bookings per day for a group: { '2026-12-12': 2, ... } */
export async function bookedCounts(store, group) {
  const { blobs } = await store.list({ prefix: `b/${group}/` });
  const counts = {};
  for (const { key: k } of blobs) {
    const day = k.split('/')[2];
    counts[day] = (counts[day] || 0) + 1;
  }
  return counts;
}

export const isFull = (counts, group, day) => (counts[day] || 0) >= CAPACITY[group];

export async function findBooking(store, { service, day }, orderId) {
  return store.get(key(service.group, day, orderId), { type: 'json' });
}

export async function saveBooking(store, { service, day }, booking) {
  await store.setJSON(key(service.group, day, booking.orderId), booking);
}

/** All bookings from `fromDay` on, sorted by day. */
export async function upcomingBookings(store, fromDay) {
  const out = [];
  for (const group of Object.keys(CAPACITY)) {
    const { blobs } = await store.list({ prefix: `b/${group}/` });
    for (const { key: k } of blobs) {
      if (k.split('/')[2] >= fromDay) out.push(await store.get(k, { type: 'json' }));
    }
  }
  return out.filter(Boolean).sort((a, b) => (a.day + a.paidAt).localeCompare(b.day + b.paidAt));
}
