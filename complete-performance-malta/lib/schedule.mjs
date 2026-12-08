// Bookable days, order references and stored bookings.
import { BUSINESS } from './business.mjs';
import { CAPACITY, LEAD_DAYS, WINDOW_DAYS, MAX_CARS, findService, findPlan } from './catalogue.mjs';

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const openWeekdays = new Set(BUSINESS.hours.flatMap(h => h.schema));
const P = BUSINESS.orderPrefix;

/** Today's date at the workshop as YYYY-MM-DD. */
export function today(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: BUSINESS.timeZone }).format(now);
}

export const addDays = (iso, n) => {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

export const isOpen = iso =>
  openWeekdays.has(WEEKDAYS[new Date(`${iso}T12:00:00Z`).getUTCDay()]) && !BUSINESS.closedDates.includes(iso);

/** Open days a customer can currently book. */
export function bookableDays(now = new Date()) {
  const t = today(now);
  const days = [];
  for (let i = LEAD_DAYS; i <= LEAD_DAYS + WINDOW_DAYS; i++) {
    const d = addDays(t, i);
    if (isOpen(d)) days.push(d);
  }
  return days;
}

export const dayLabel = iso =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).replace(',', '');

// ---------- Order references ----------
// Booking:     CP-<SERVICE>-<YYYYMMDD>-<random>
// Membership:  CP-SUB-<PLAN>-<MEMBERID>-<CARS><M|Y>-<INVITER|X>-<random>   (first payment)
const BOOKING_RE = new RegExp(`^${P}-([A-Z-]+?)-(\\d{4})(\\d{2})(\\d{2})-[A-Z0-9]+$`);
const SUB_RE = new RegExp(`^${P}-SUB-([A-Z]+)-([A-F0-9]{12})-([1-9])([MY])-([A-F0-9]{12}|X)-[A-Z0-9]+$`);

export function parseOrderId(orderId) {
  const s = SUB_RE.exec(orderId || '');
  if (s) {
    const plan = findPlan(s[1].toLowerCase());
    if (!plan || Number(s[3]) > MAX_CARS) return null;
    return {
      type: 'membership', plan, memberId: s[2],
      options: { cars: Number(s[3]), billing: s[4] === 'Y' ? 'year' : 'month', invited: s[5] !== 'X' },
      inviter: s[5] === 'X' ? null : s[5],
    };
  }
  const m = BOOKING_RE.exec(orderId || '');
  if (!m) return null;
  const service = findService(m[1].toLowerCase());
  return service ? { type: 'booking', service, day: `${m[2]}-${m[3]}-${m[4]}` } : null;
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

export async function getStore() {
  try {
    const blobs = await import('@netlify/blobs');
    return blobs.getStore({ name: 'complete-performance', consistency: 'strong' });
  } catch {
    memory ||= memoryStore();
    return memory;
  }
}

// One blob per booking, so simultaneous payments never overwrite each other.
const bookingKey = (group, day, id) => `b/${group}/${day}/${id}`;

/** Number of bookings per day for a group: { '2026-12-12': 2, ... } */
export async function bookedCounts(store, group) {
  const { blobs } = await store.list({ prefix: `b/${group}/` });
  const counts = {};
  for (const { key } of blobs) {
    const day = key.split('/')[2];
    counts[day] = (counts[day] || 0) + 1;
  }
  return counts;
}

export const isFull = (counts, group, day) => (counts[day] || 0) >= CAPACITY[group];

export const findBooking = (store, service, day, id) => store.get(bookingKey(service.group, day, id), { type: 'json' });

export async function saveBooking(store, service, day, booking) {
  await store.setJSON(bookingKey(service.group, day, booking.id), booking);
}

/** All bookings from `fromDay` on, sorted by day. */
export async function upcomingBookings(store, fromDay) {
  const out = [];
  for (const group of Object.keys(CAPACITY)) {
    const { blobs } = await store.list({ prefix: `b/${group}/` });
    for (const { key } of blobs) {
      if (key.split('/')[2] >= fromDay) out.push(await store.get(key, { type: 'json' }));
    }
  }
  return out.filter(Boolean).sort((a, b) => (a.day + a.createdAt).localeCompare(b.day + b.createdAt));
}

/** Contact details myPOS passes back in the payment notification. */
export const customerFrom = d => ({
  name: [d.CustomerFirstNames, d.CustomerFamilyName].filter(Boolean).join(' '),
  email: d.CustomerEmail || '',
  phone: d.CustomerPhone || '',
});
