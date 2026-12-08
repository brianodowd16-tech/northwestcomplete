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
  freeCancelDays: 30,    // full refund if cancelled at least this many days out
  rescheduleDays: 7,     // self-service date changes allowed until this many days out
  holdMinutes: 30,       // dates are held this long while the guest pays
  vessels: 2,            // boats available per slot
  leadDaysCharter: 2,
  leadDaysEscape: 3,     // short trips can be booked three days ahead
};

// Short, all-inclusive trips for a founder or CEO and the people they want with them.
// Prices are per person, per night, before seasonal adjustment and automatic offers.
export const EXPERIENCES = {
  harbour: {
    id: 'harbour', kind: 'stay', name: 'The Grand Harbour night', short: 'Grand Harbour',
    nightsLabel: '1 or 2 nights', perPersonNight: 7740, minGuests: 2, maxGuests: 8, minNights: 1, maxNights: 2,
    blurb: 'Land in the afternoon, be on the water by four. A night above the harbour in Valletta, a full day at sea, and home the next evening. Easy to fit around a board meeting in Europe.',
    stay: 'Harbour-view suites in Valletta, one per guest',
    includes: ['Fast private boat, skipper and guide', 'Dinner the night you land, lunch on board', 'A treatment each in the spa', 'Car from the plane and back', 'All dive, spearfishing and fishing equipment'],
  },
  gozo: {
    id: 'gozo', kind: 'stay', name: 'The Gozo weekend', short: 'Gozo weekend',
    nightsLabel: '2 or 3 nights', perPersonNight: 7140, minGuests: 4, maxGuests: 12, minNights: 2, maxNights: 3,
    blurb: 'Thursday to Sunday for you and your friends. A restored farmhouse on Gozo that is yours alone, the best diving on the islands at Dwejra and Xlendi, and a long lunch from what you caught.',
    stay: 'A private farmhouse on Gozo with its own pool',
    includes: ['Private boat, skipper and guide every day', 'Helicopter or fast boat across from Malta', 'A chef in the farmhouse every evening', 'A treatment each in the spa, every day', 'Every meal, drink and transfer'],
  },
  villa: {
    id: 'villa', kind: 'stay', name: 'The villa and yacht', short: 'Villa & yacht',
    nightsLabel: '3 or 4 nights', perPersonNight: 10140, minGuests: 6, maxGuests: 12, minNights: 3, maxNights: 4,
    blurb: 'The whole villa and a crewed motor yacht for the group. Built for a leadership team or a milestone: work in the morning if you need to, sea all afternoon, nobody else around.',
    stay: 'A whole villa with house staff, chef and pool',
    includes: ['30m crewed motor yacht every day', 'House chef, housekeeping and drivers', 'A spa therapist who comes to the villa', 'A big-game fishing day on a sportfisher', 'Every meal, drink and transfer'],
  },
};

export const FOCUS = {
  spear: { id: 'spear', name: 'Freediving and spearfishing', note: 'Breath-hold hunting for grouper, amberjack and dentex, with a freediving instructor in the water beside you.' },
  scuba: { id: 'scuba', name: 'Scuba and wrecks', note: 'The Um El Faroud, HMS Maori, the Blue Hole and the Inland Sea. You need a certification; if you don’t have one, we can arrange a try-dive.' },
  biggame: { id: 'biggame', name: 'Big-game fishing', note: 'Trolling and stand-up for bluefin tuna, dorado and amberjack. Catch and release, or keep what you will eat.' },
  mixed: { id: 'mixed', name: 'A mix of everything', note: 'The skipper looks at the sea each morning and plans the day around it.' },
};

// The boat for the trip. One per booking; price is per day of the trip.
// `included` names the trips where this boat is already in the price.
export const VESSELS = [
  { id: 'v-day',   group: 'vessel', name: 'Fast day boat', short: 'Day boat', unit: 'day', price: 0, included: ['harbour', 'gozo'], not: ['villa'], desc: '12m, skipper and guide. Quickest to the dive sites.' },
  { id: 'v-yacht', group: 'vessel', name: '30m motor yacht', short: '30m yacht', unit: 'day', price: 14400, included: ['villa'], desc: 'Captain, three crew and a chef. Shade, cabins, a proper lunch.' },
  { id: 'v-super', group: 'vessel', name: '45m superyacht', short: '45m superyacht', unit: 'day', price: 31200, desc: 'Seven crew, a tender, jet skis and a dive platform at the stern.' },
];

// What the trip is for. No charge: each one changes what is laid on.
export const OCCASIONS = [
  { id: 'o-friends',  group: 'occasion', name: 'Friends’ trip', unit: 'booking', price: 0, perk: 'A fish restaurant in Marsaxlokk closed for your last lunch' },
  { id: 'o-offsite',  group: 'occasion', name: 'Leadership offsite', unit: 'booking', price: 0, perk: 'A quiet room ashore each morning, printing, and the boat at one' },
  { id: 'o-deal',     group: 'occasion', name: 'Closing a deal', unit: 'booking', price: 0, perk: 'A private dinner on the last night, with a bottle from the year you founded' },
  { id: 'o-birthday', group: 'occasion', name: 'Birthday or milestone', unit: 'booking', price: 0, perk: 'Cake, a vintage bottle and the boat dressed for the day' },
];

// unit: booking | person | day | personDay   (day = nights of the stay)
export const EXTRAS = [
  { id: 'fbo',        cat: 'Travel', name: 'Private jet handling on the tarmac', unit: 'booking',   price: 2400,  desc: 'Met at the aircraft, cleared in the car, at sea within the hour.' },
  { id: 'heli',       cat: 'Travel', name: 'Helicopter between the islands',     unit: 'booking',   price: 10800, desc: 'Fifteen minutes over Comino instead of the ferry.', not: ['gozo'] },
  { id: 'driver',     cat: 'Travel', name: 'Car and driver on call',              unit: 'day',       price: 2880,  desc: 'Ten hours a day, for meetings or the old city.', not: ['villa'] },
  { id: 'security',   cat: 'Travel', name: 'Close protection',                    unit: 'day',       price: 2700,  desc: 'One licensed officer, ashore and on board.' },
  { id: 'chef',       cat: 'Table',  name: 'A guest chef for one night',          unit: 'booking',   price: 14400, desc: 'A Michelin-starred chef cooks your catch on deck.' },
  { id: 'caviar',     cat: 'Table',  name: 'Champagne and caviar on board',       unit: 'booking',   price: 1740,  desc: 'Dom Pérignon and 50g of Oscietra, once during the trip.' },
  { id: 'photo',      cat: 'At sea', name: 'Underwater photographer and film',    unit: 'day',       price: 2340,  desc: 'Edited film and stills, delivered before you fly home.' },
  { id: 'instructor', cat: 'At sea', name: 'Private PADI instructor',             unit: 'day',       price: 2100,  desc: 'One-to-one coaching, or a try-dive for anyone new.' },
  { id: 'gear',       cat: 'At sea', name: 'Pro equipment upgrade',               unit: 'personDay', price: 360,   desc: 'Carbon fins, low-volume masks, tuned spearguns.' },
  { id: 'massage',    cat: 'Spa',    name: 'A second daily treatment',            unit: 'personDay', price: 960,   desc: 'Massage, facial or hammam, on top of the one included.' },
  { id: 'ivdrip',     cat: 'Spa',    name: 'Recovery IV and hyperbaric session',  unit: 'person',    price: 1440,  desc: 'Medically supervised, after a long day of deep dives.' },
];
export const ADDONS = [...VESSELS, ...OCCASIONS, ...EXTRAS];

// Automatic offers. Applied to the trip itself, never to extras, and they stack up to OFFER_CAP.
export const OFFER_CAP = 0.2;
export function offers(state, opts = {}) {
  const out = [], g = Number(state.guests) || 0;
  if (g >= 10) out.push({ id: 'group', label: 'Group of 10 or more', pct: 0.15 });
  else if (g >= 6) out.push({ id: 'group', label: 'Group of 6 or more', pct: 0.1 });
  if (state.date) {
    const dow = new Date(state.date + 'T00:00:00Z').getUTCDay();
    if (dow >= 1 && dow <= 3) out.push({ id: 'midweek', label: 'Arriving Monday to Wednesday', pct: 0.1 });
    if (daysBetween(todayISO(opts.now), state.date) >= 60) out.push({ id: 'early', label: 'Booked two months ahead', pct: 0.05 });
  }
  return out;
}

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
    if (daysBetween(todayISO(opts.now), state.date) < lead) errors.push(`Stays can be booked from ${lead} days ahead`);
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

  const tripSum = lines.reduce((t, l) => t + l.amount, 0);
  const chosen = (state.addons || []).filter((id, i, a) => a.indexOf(id) === i);
  const pick = (grp) => chosen.find((id) => ADDONS.find((z) => z.id === id && z.group === grp));
  const vessel = ADDONS.find((z) => z.id === pick('vessel')) || VESSELS.find((v) => (v.included || []).includes(x.id));
  const base = VESSELS.find((v) => (v.included || []).includes(x.id));
  if (vessel && vessel.id !== base.id && !(vessel.not || []).includes(x.id)) {
    lines.push({ label: `${vessel.name} instead of the ${base.name.toLowerCase()}`, amount: round((vessel.price - base.price) * days), addon: vessel.id });
  }
  const occ = ADDONS.find((z) => z.id === pick('occasion'));
  if (occ) lines.push({ label: `${occ.name}: ${occ.perk.charAt(0).toLowerCase()}${occ.perk.slice(1)}`, amount: 0, addon: occ.id, note: 'included' });

  const off = offers({ ...state, guests }, opts);
  let pctSum = 0;
  for (const o of off) {
    const p = Math.min(o.pct, OFFER_CAP - pctSum); if (p <= 0) break; pctSum += p;
    lines.push({ label: o.label, amount: -round(tripSum * p), offer: o.id });
  }

  for (const id of chosen) {
    const a = EXTRAS.find((z) => z.id === id);
    if (!a || (a.not || []).includes(x.id)) continue;
    const mult = { booking: 1, person: guests, day: days, personDay: guests * days }[a.unit];
    lines.push({ label: a.name, amount: round(a.price * mult), addon: id });
  }

  const subtotal = lines.reduce((s, l) => s + l.amount, 0);
  const saving = -lines.filter((l) => l.offer).reduce((s, l) => s + l.amount, 0);
  const pct = Math.max(0, Math.min(50, Number(opts.promoPct) || 0));
  const discount = round((subtotal * pct) / 100);
  const total = subtotal - discount;

  const daysOut = state.date ? daysBetween(todayISO(opts.now), state.date) : 999;
  const payInFull = daysOut <= CONFIG.balanceDueDays;
  const deposit = payInFull ? total : round(total * CONFIG.depositRate);
  return {
    errors, lines, subtotal, saving, perGuest: guests ? round((subtotal - discount) / guests) : 0, discount, promoPct: pct, total, deposit, balance: total - deposit, payInFull,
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
  const v = VESSELS.find((z) => (state.addons || []).includes(z.id));
  return `${x.name}, ${state.nights} night${state.nights > 1 ? 's' : ''} from ${state.date}, ${state.guests} guests${v ? `, ${v.short}` : ''}, ${f.toLowerCase()}`;
}
