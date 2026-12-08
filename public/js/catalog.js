// Single source of truth for products, pricing and policy.
// Imported by the browser (live quotes) AND the Worker (authoritative quotes),
// so the price a guest sees is always the price they are charged.

export const CONFIG = {
  brand: 'complete.',
  domain: 'complete.holiday',
  currency: 'EUR',
  email: 'brian@complete.holiday', owner: 'Brían',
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

// The three all-inclusive packages. Prices are per person, per night, before seasonal adjustment.
export const EXPERIENCES = {
  harbour: {
    id: 'harbour', kind: 'stay', name: 'Valletta & the Grand Harbour', short: 'Valletta',
    nightsLabel: '3 to 6 nights', perPersonNight: 1290, minGuests: 2, maxGuests: 6, minNights: 3, maxNights: 6,
    blurb: 'A sea-view suite in Valletta and the boat waiting below it each morning. Good for a first visit, or a long weekend that is really about the water.',
    stay: 'Five-star suite overlooking the Grand Harbour',
    includes: ['Private boat, skipper and guide every day', 'Breakfast, lunch on board and dinner each night', 'One spa treatment per guest per day', 'Airport and harbour transfers', 'All dive, spearfishing and fishing equipment'],
  },
  gozo: {
    id: 'gozo', kind: 'stay', name: 'Malta & Gozo', short: 'Malta & Gozo',
    nightsLabel: '6 to 10 nights', perPersonNight: 1190, minGuests: 2, maxGuests: 8, minNights: 6, maxNights: 10,
    blurb: 'Half the week in Valletta, half in a restored farmhouse on Gozo. The Gozo side is quieter and the diving is the best on the islands: Dwejra, the Inland Sea, Xlendi.',
    stay: 'Valletta suite, then a private farmhouse with pool on Gozo',
    includes: ['Everything in the Valletta stay', 'Private farmhouse on Gozo with its own pool', 'Ferry or helicopter crossing, your choice', 'Dinner in Marsaxlokk from your own catch', 'A private chef for two evenings on Gozo'],
  },
  villa: {
    id: 'villa', kind: 'stay', name: 'Private villa & yacht', short: 'Villa & yacht',
    nightsLabel: '7 to 14 nights', perPersonNight: 1690, minGuests: 4, maxGuests: 8, minNights: 7, maxNights: 14,
    blurb: 'For families and groups. A whole villa with staff, and a crewed motor yacht instead of a day boat, so you can stay out at Comino overnight if the weather is right.',
    stay: 'Whole villa with house staff, chef and pool',
    includes: ['Crewed motor yacht every day, with overnights possible', 'House chef, housekeeping and a driver', 'Spa therapist who comes to the villa', 'Big-game fishing days with a sportfisher', 'Every meal, drink and transfer'],
  },
};

export const FOCUS = {
  spear: { id: 'spear', name: 'Freediving and spearfishing', note: 'Breath-hold hunting for grouper, amberjack and dentex, with a freediving instructor in the water beside you.' },
  scuba: { id: 'scuba', name: 'Scuba and wrecks', note: 'The Um El Faroud, HMS Maori, the Blue Hole and the Inland Sea. You need a certification; if you don’t have one, we can arrange a try-dive or a course.' },
  biggame: { id: 'biggame', name: 'Big-game fishing', note: 'Trolling and stand-up for bluefin tuna, dorado and amberjack. Catch and release, or keep what you will eat.' },
  mixed: { id: 'mixed', name: 'A mix of everything', note: 'The skipper looks at the sea each morning and plans the day around it.' },
};

// unit: booking | person | day | personDay   (day = nights of the stay)
export const ADDONS = [
  { id: 'photo',      cat: 'At sea', name: 'Underwater photographer and film', unit: 'day',       price: 390, desc: 'Edited film and stills, delivered before you fly home.' },
  { id: 'instructor', cat: 'At sea', name: 'Private PADI instructor',          unit: 'day',       price: 350, desc: 'One-to-one coaching, a try-dive or a full course.' },
  { id: 'gear',       cat: 'At sea', name: 'Pro equipment upgrade',            unit: 'personDay', price: 60,  desc: 'Carbon fins, low-volume masks, tuned spearguns.' },
  { id: 'caviar',     cat: 'Table',  name: 'Champagne and caviar on board',    unit: 'booking',   price: 290, desc: 'Dom Pérignon and 50g of Oscietra, once during the stay.' },
  { id: 'massage',    cat: 'Spa',    name: 'A second daily treatment',         unit: 'personDay', price: 160, desc: 'Massage, facial or hammam, on top of the one included.' },
  { id: 'couples',    cat: 'Spa',    name: 'Couples’ sea-salt ritual',         unit: 'booking',   price: 420, desc: 'Salt scrub, hammam and massage, side by side.' },
  { id: 'ivdrip',     cat: 'Spa',    name: 'Recovery IV and hyperbaric session', unit: 'person',  price: 240, desc: 'Medically supervised, after a long day of deep dives.' },
  { id: 'heli',       cat: 'Travel', name: 'Helicopter to Gozo',               unit: 'booking',   price: 1800, desc: 'Fifteen minutes over the islands instead of the ferry.' },
  { id: 'driver',     cat: 'Travel', name: 'Chauffeur on call all week',       unit: 'day',       price: 480, desc: 'A car and driver for ten hours a day.', not: ['villa'] },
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
  if (x.kind === 'day') return [[s.date, s.slot === 'pm' ? 'pm' : 'am']];
  const n = s.nights;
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

  if (guests < x.minGuests || guests > x.maxGuests) errors.push(`${x.name} is for ${x.minGuests} to ${x.maxGuests} guests`);
  if (x.kind === 'stay' && (nights < x.minNights || nights > x.maxNights)) errors.push(`${x.name} is ${x.minNights} to ${x.maxNights} nights`);
  if (!state.focus || !FOCUS[state.focus]) errors.push('Choose what you want to do');
  if (!state.date || !/^\d{4}-\d{2}-\d{2}$/.test(state.date)) errors.push('Choose a date');
  else {
    const lead = x.kind === 'stay' ? CONFIG.leadDaysEscape : CONFIG.leadDaysCharter;
    if (daysBetween(todayISO(opts.now), state.date) < lead) errors.push(`Please book at least ${lead} days ahead, or message Brían about sooner dates`);
  }

  if (state.date) {
    if (x.kind === 'day') {
      const { factor, label } = seasonFactor(state.date);
      lines.push({ label: `${x.name} · private vessel for up to ${x.includedGuests}`, amount: round(x.base * factor), note: factor !== 1 ? label : '' });
      const extra = Math.max(0, guests - x.includedGuests);
      if (extra) lines.push({ label: `${extra} additional guest${extra > 1 ? 's' : ''}`, amount: round(extra * x.extraGuest * factor) });
    } else if (nights > 0) {
      let sum = 0;
      for (let i = 0; i < nights; i++) sum += x.perPersonNight * seasonFactor(addDays(state.date, i)).factor;
      lines.push({ label: `${x.name}, ${guests} guests for ${nights} nights`, amount: round(sum * guests), note: 'seasonal rate per night' });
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
  return `${x.name}, ${state.nights} nights from ${state.date}, ${state.guests} guests, ${f.toLowerCase()}`;
}
