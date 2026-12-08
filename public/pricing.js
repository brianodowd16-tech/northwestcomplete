// Single source of truth for packages, experiences and pricing (used by browser AND server).
// All prices are in EUR. Every wedding is a private three-day programme.
export const CONFIG = {
  brand: 'Complete Weddings',
  currency: 'EUR',
  depositPct: 0.3,
  balanceDueDays: 90,
  leadDays: 120,
  days: 3,
  dailyCapacity: 1,
  holdHours: 72,
  bank: { name: 'Complete Weddings Ltd', iban: 'MT00 XXXX 0000 0000 0000 0000 0000 000', bic: 'XXXXMTMT', bankName: 'Your bank, Malta' }, // replace with real details
  email: 'hello@complete.weddings',
  fx: { EUR: 1, USD: 1.08, GBP: 0.85, AUD: 1.65 }, // indicative display rates; invoiced in EUR
  included: ['Exclusive-use palazzo hotel, every night', 'Superyacht and crew, every day', 'Helicopter and seaplane transfers', 'Skydiving, golf, diving, wakeboarding, fishing', 'Spa', 'Food, drink, music, flowers, photo and film', 'Legal ceremony paperwork', 'Brían and the team on site throughout'],
  packages: [
    { id: 'comino', name: 'Comino', guestsIncluded: 60, maxGuests: 90, base: 5700000, perGuest: 39000, includes: ['One 60 m superyacht', 'Palazzo venue'] },
    { id: 'gozo', name: 'Gozo', guestsIncluded: 120, maxGuests: 200, base: 15600000, perGuest: 54000, includes: ['Two superyachts', 'Fortress venue, fireworks, headline band'] },
    { id: 'malta', name: 'Malta', guestsIncluded: 200, maxGuests: 400, base: 38400000, perGuest: 72000, includes: ['Hotel buy-out, private jet handling', 'International headline artist'] },
  ],
  addons: [],
  // month index 0-11 -> multiplier
  season: [0.85, 0.85, 0.9, 1, 1.05, 1.15, 1.2, 1.2, 1.15, 1.05, 0.9, 0.85],
};

export const CURRENCIES = ['USD', 'GBP', 'EUR', 'AUD'];
export function guessCurrency() {
  const l = (typeof navigator !== 'undefined' && navigator.language) || '';
  return /US/.test(l) ? 'USD' : /GB/.test(l) ? 'GBP' : /AU|NZ/.test(l) ? 'AUD' : 'EUR';
}
const SYM = { EUR: '€', USD: '$', GBP: '£', AUD: 'A$' };
export const fmt = (n, cur = 'EUR') => SYM[cur] + Math.round(n * CONFIG.fx[cur]).toLocaleString('en-US');
export const fmtShort = (n, cur = 'EUR') => { const v = n * CONFIG.fx[cur]; return SYM[cur] + (v >= 1e6 ? (v / 1e6).toFixed(v >= 1e7 ? 0 : 1).replace(/\.0$/, '') + 'M' : Math.round(v / 1e3) + 'k'); };

// tailoring: length, exclusivity, payment
export const OPTIONS = {
  days: [{ v: 3, label: '3 days', mult: 1 }, { v: 4, label: '4 days', mult: 1.3 }, { v: 5, label: '5 days', mult: 1.55 }],
  privacy: [{ v: 'private', label: 'Private', desc: 'Your venues and yachts are private on the day.', pct: 0 },
            { v: 'total', label: 'Total exclusivity', desc: 'Every venue, hotel and yacht closed to others for your whole stay.', pct: 0.2 }],
  pay: [{ v: 'deposit', label: '30% deposit', desc: 'Balance due 90 days before arrival.' }, { v: 'full', label: 'Pay in full', desc: '5% off the total.' }],
};
export const OFFERS = { payFull: 0.05, early: 0.03, earlyDays: 365 };

// the wedding occupies `days` consecutive dates starting at `date`
export const span = (date, days = CONFIG.days) => [...Array(Math.max(1, +days || CONFIG.days))].map((_, i) => new Date(Date.parse(date + 'T12:00:00Z') + i * 864e5).toISOString().slice(0, 10));

export function quote({ date, packageId, guests, days = 3, privacy = 'private', pay = 'deposit' }) {
  const pkg = CONFIG.packages.find((p) => p.id === packageId);
  if (!pkg) return null;
  const g = Math.max(10, Math.min(pkg.maxGuests, parseInt(guests, 10) || pkg.guestsIncluded));
  const D = OPTIONS.days.find((x) => x.v === +days) || OPTIONS.days[0];
  const P = OPTIONS.privacy.find((x) => x.v === privacy) || OPTIONS.privacy[0];
  const full = pay === 'full';
  const m = date ? CONFIG.season[new Date(date + 'T12:00:00Z').getUTCMonth()] : 1;
  const lines = [{ label: `${pkg.name}, ${D.label}, ${pkg.guestsIncluded} guests`, amount: pkg.base * D.mult }];
  const extra = Math.max(0, g - pkg.guestsIncluded);
  if (extra) lines.push({ label: `${extra} extra guests`, amount: extra * pkg.perGuest * D.mult });
  let sub = lines.reduce((s, l) => s + l.amount, 0);
  if (m !== 1) { const a = sub * (m - 1); lines.push({ label: m < 1 ? `Off-season rate, ${Math.round((1 - m) * 100)}% off` : `Peak-season rate, +${Math.round((m - 1) * 100)}%`, amount: a, offer: m < 1 }); sub += a; }
  if (P.pct) { const a = sub * P.pct; lines.push({ label: `${P.label}, +${P.pct * 100}%`, amount: a }); sub += a; }
  if (date && Date.parse(date) - Date.now() >= OFFERS.earlyDays * 864e5) { const a = -sub * OFFERS.early; lines.push({ label: `Reserved 12+ months ahead, ${OFFERS.early * 100}% off`, amount: a, offer: true }); sub += a; }
  if (full) { const a = -sub * OFFERS.payFull; lines.push({ label: `Paid in full, ${OFFERS.payFull * 100}% off`, amount: a, offer: true }); sub += a; }
  const total = Math.round(sub);
  return { packageId: pkg.id, guests: g, days: D.v, privacy: P.v, pay: full ? 'full' : 'deposit', seasonMultiplier: m, lines, total, deposit: full ? total : Math.round(total * CONFIG.depositPct) };
}
