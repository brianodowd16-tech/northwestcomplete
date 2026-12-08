// Single source of truth for products, pricing and policy.
// Imported by the browser (live quotes) AND the Worker (authoritative quotes),
// so the price a guest sees is always the price they are charged.

export const CONFIG = {
  brand: 'complete.',
  domain: 'complete.holiday',
  currency: 'EUR',
  email: 'concierge@complete.holiday',
  whatsapp: '35699000000', // international format, digits only — replace with the real number
  harbour: 'Grand Harbour Marina, Birgu, Malta',
  depositRate: 0.3,      // paid at booking
  balanceDueDays: 14,    // balance charged automatically this many days before the trip
  freeCancelDays: 45,    // full refund if cancelled at least this many days out
  rescheduleDays: 14,    // self-service date changes allowed until this many days out
  holdMinutes: 30,       // dates are held this long while the guest pays
  vessels: 2,            // boats available per slot
  leadDaysCharter: 2,    // earliest bookable day charter = today + N
  leadDaysEscape: 7,
};

export const EXPERIENCES = {
  half: {
    id: 'half', kind: 'day', name: 'Half-Day Charter', hours: 4,
    blurb: 'Four hours on a private tender. Two dive or hunting sites, champagne at anchor, home by lunch or for sunset.',
    base: 1450, includedGuests: 4, extraGuest: 195, minGuests: 1, maxGuests: 8,
    includes: ['Private skipper & dive guide', 'All dive & spearfishing equipment', 'Hotel pick-up and drop-off', 'Champagne & fresh fruit at anchor'],
  },
  full: {
    id: 'full', kind: 'day', name: 'Full-Day Charter', hours: 8,
    blurb: 'Gozo, Comino and the deep reefs. Three sites and a long lunch cooked on board from what you caught.',
    base: 2650, includedGuests: 4, extraGuest: 295, minGuests: 1, maxGuests: 8,
    includes: ['Private skipper, guide & all equipment', 'Chef on board & catch-to-plate lunch', 'Premium wine pairing', 'Gozo & Comino routes'],
  },
  escape: {
    id: 'escape', kind: 'stay', name: 'All-Inclusive Escape', perPersonNight: 1190,
    blurb: 'Your whole stay is planned for you: a five-star sea-view suite, a private charter every day, daily spa rituals and a private chef.',
    minGuests: 2, maxGuests: 8, minNights: 3, maxNights: 14,
    includes: ['Five-star sea-view suite', 'Full-day private charter every day', 'One spa ritual per guest per day', 'All meals, drinks & transfers', '24/7 personal concierge'],
  },
};

export const FOCUS = {
  spear: { id: 'spear', name: 'Freediving & Spearfishing', note: 'Breath-hold hunting for grouper, amberjack and dentex with a certified freediving instructor.' },
  scuba: { id: 'scuba', name: 'Scuba & Wrecks', note: 'The Um El Faroud, HMS Maori, the Blue Hole and Inland Sea. Certification required (we can arrange a try-dive).' },
  biggame: { id: 'biggame', name: 'Big-Game Fishing', note: 'Trolling and stand-up for bluefin tuna, dorado (lampuki) and amberjack. Catch-and-release or catch-to-table.' },
  mixed: { id: 'mixed', name: 'A bit of everything', note: 'Your guide reads the sea each morning and plans the best mix of diving, hunting and fishing for the day.' },
};

// unit: booking | person | day | personDay   (day = charter days; 1 for day charters, nights for escapes)
export const ADDONS = [
  { id: 'photo',    cat: 'Sea',   name: 'Underwater photographer & film', unit: 'day',       price: 390, desc: 'Edited 4K film and stills delivered within 48 hours.' },
  { id: 'instructor', cat: 'Sea', name: 'Private PADI instructor',        unit: 'day',       price: 350, desc: 'One-to-one coaching, try-dives or a certification course.' },
  { id: 'gear',     cat: 'Sea',   name: 'Pro equipment upgrade',          unit: 'personDay', price: 60,  desc: 'Carbon fins, low-volume masks and custom-tuned spearguns.' },
  { id: 'chef',     cat: 'Table', name: 'Chef’s seafood tasting on board', unit: 'person',   price: 85,  desc: 'Seven courses of raw bar and grill, served at anchor.', not: ['full', 'escape'] },
  { id: 'catch',    cat: 'Table', name: 'Catch-to-table dinner ashore',   unit: 'person',    price: 120, desc: 'Your catch cooked by a partner restaurant in Marsaxlokk.' },
  { id: 'caviar',   cat: 'Table', name: 'Champagne & caviar service',     unit: 'booking',   price: 290, desc: 'Dom Pérignon with 50g of Oscietra on ice.' },
  { id: 'massage',  cat: 'Spa',   name: 'Post-dive deep-tissue massage',  unit: 'person',    price: 180, desc: 'Ninety minutes, in your suite or at our partner spa.' },
  { id: 'couples',  cat: 'Spa',   name: 'Couples’ sea-salt ritual',       unit: 'booking',   price: 420, desc: 'Salt scrub, hammam and massage with Maltese botanicals.' },
  { id: 'ivdrip',   cat: 'Spa',   name: 'Recovery IV & hyperbaric session', unit: 'person',  price: 240, desc: 'Medically supervised hydration and recovery.' },
  { id: 'heli',     cat: 'Luxe',  name: 'Helicopter transfer to Gozo',    unit: 'booking',   price: 1800, desc: 'Fifteen minutes over the islands instead of the ferry.' },
  { id: 'driver',   cat: 'Luxe',  name: 'Chauffeur on call',              unit: 'day',       price: 480, desc: 'A Mercedes V-Class and a driver, 10 hours a day.' },
];

// Seasonal pricing. Peak covers the warm-water months.
export function seasonFactor(date) {
  const m = Number(date.slice(5, 7));
  if (m >= 6 && m <= 9) return { factor: 1.2, label: 'Peak season' };
  if (m === 4 || m === 5 || m === 10) return { factor: 1, label: 'Shoulder season' };
  return { factor: 0.85, label: 'Winter season' };
}

export function addDays(date, n) {
  const d = new Date(date + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
export function todayISO(now = Date.now()) {
  // Malta is UTC+1/+2; Malta local date is what matters for lead times.
  return new Date(now + 60 * 60 * 1000).toISOString().slice(0, 10);
}
export function daysBetween(a, b) {
  return Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000);
}

// Which (date, slot) pairs a booking occupies. slot: am | pm.
export function occupiedSlots(s) {
  const x = EXPERIENCES[s.experience];
  if (!x || !s.date) return [];
  if (x.id === 'half') return [[s.date, s.slot === 'pm' ? 'pm' : 'am']];
  const n = x.id === 'full' ? 1 : s.nights;
  const out = [];
  for (let i = 0; i < n; i++) { const d = addDays(s.date, i); out.push([d, 'am'], [d, 'pm']); }
  return out;
}

const round = (n) => Math.round(n);

/**
 * state: { experience, focus, date, slot, nights, guests, addons: [ids] }
 * opts:  { promoPct, now }
 * Returns a full, itemised quote plus validation errors.
 */
export function quote(state, opts = {}) {
  const errors = [];
  const x = EXPERIENCES[state.experience];
  const lines = [];
  if (!x) return { errors: ['Choose an experience'], lines, total: 0, deposit: 0, balance: 0 };
  const guests = Math.floor(Number(state.guests) || 0);
  const nights = x.kind === 'stay' ? Math.floor(Number(state.nights) || 0) : 0;
  const days = x.kind === 'stay' ? nights : 1;

  if (guests < x.minGuests || guests > x.maxGuests) errors.push(`${x.name} is for ${x.minGuests}–${x.maxGuests} guests`);
  if (x.kind === 'stay' && (nights < x.minNights || nights > x.maxNights)) errors.push(`Stays are ${x.minNights}–${x.maxNights} nights`);
  if (!state.focus || !FOCUS[state.focus]) errors.push('Choose what you want to do');
  if (!state.date || !/^\d{4}-\d{2}-\d{2}$/.test(state.date)) errors.push('Choose a date');
  else {
    const lead = x.kind === 'stay' ? CONFIG.leadDaysEscape : CONFIG.leadDaysCharter;
    if (daysBetween(todayISO(opts.now), state.date) < lead) errors.push(`Book at least ${lead} days ahead, or message us for last-minute dates`);
  }
  if (x.id === 'half' && !['am', 'pm'].includes(state.slot)) errors.push('Choose morning or afternoon');

  if (state.date) {
    if (x.kind === 'day') {
      const { factor, label } = seasonFactor(state.date);
      lines.push({ label: `${x.name} · private vessel for up to ${x.includedGuests}`, amount: round(x.base * factor), note: factor !== 1 ? label : '' });
      const extra = Math.max(0, guests - x.includedGuests);
      if (extra) lines.push({ label: `${extra} additional guest${extra > 1 ? 's' : ''}`, amount: round(extra * x.extraGuest * factor) });
    } else if (nights > 0) {
      let sum = 0;
      for (let i = 0; i < nights; i++) sum += x.perPersonNight * seasonFactor(addDays(state.date, i)).factor;
      lines.push({ label: `${x.name} · ${guests} guest${guests > 1 ? 's' : ''} × ${nights} nights`, amount: round(sum * guests), note: 'Seasonal rates applied per night' });
    }
  }

  const chosen = (state.addons || []).filter((id, i, a) => a.indexOf(id) === i);
  for (const id of chosen) {
    const a = ADDONS.find((z) => z.id === id);
    if (!a || (a.not || []).includes(x.id)) continue;
    const mult = { booking: 1, person: guests, day: days, personDay: guests * days }[a.unit];
    lines.push({ label: a.name, amount: round(a.price * mult), addon: id });
  }

  const subtotal = lines.reduce((s, l) => s + l.amount, 0);
  const pct = Math.max(0, Math.min(50, Number(opts.promoPct) || 0));
  const discount = round((subtotal * pct) / 100);
  const total = subtotal - discount;

  const daysOut = state.date ? daysBetween(todayISO(opts.now), state.date) : 999;
  const payInFull = daysOut <= CONFIG.balanceDueDays;
  const deposit = payInFull ? total : round(total * CONFIG.depositRate);
  return {
    errors, lines, subtotal, discount, promoPct: pct, total, deposit, balance: total - deposit, payInFull,
    balanceDueDate: state.date && !payInFull ? addDays(state.date, -CONFIG.balanceDueDays) : null,
    freeCancelUntil: state.date && daysOut > CONFIG.freeCancelDays ? addDays(state.date, -CONFIG.freeCancelDays) : null,
    endDate: state.date ? addDays(state.date, Math.max(0, days - 1) + (x.kind === 'stay' ? 1 : 0)) : null,
  };
}

export function fmtEUR(n) {
  return new Intl.NumberFormat('en-IE', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 }).format(n);
}

export function summarise(state) {
  const x = EXPERIENCES[state.experience];
  if (!x) return '';
  const f = FOCUS[state.focus]?.name || '';
  const when = x.id === 'half' ? `${state.date} ${state.slot === 'pm' ? 'afternoon' : 'morning'}` : x.kind === 'stay' ? `${state.date}, ${state.nights} nights` : state.date;
  return `${x.name} · ${f} · ${when} · ${state.guests} guest${state.guests > 1 ? 's' : ''}`;
}
