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
  wireAbove: 100000, // amounts above this are steered to wire transfer
  whatsapp: '35699000000',
  fx: { EUR: 1, USD: 1.08, GBP: 0.85, AUD: 1.65 }, // indicative display rates; invoiced in EUR
  included: ['Exclusive-use palazzo hotel, 3 nights', 'Superyacht and crew, all 3 days', 'Helicopter and seaplane transfers', 'Skydiving, golf, diving, wakeboarding, fishing', 'Spa', 'Food, drink, music, flowers, photo and film', 'Legal ceremony paperwork', 'Brían and the team on site throughout'],
  packages: [
    { id: 'comino', name: 'Comino', guestsIncluded: 60, maxGuests: 90, base: 950000, perGuest: 6500, includes: ['One 60 m superyacht', 'Palazzo venue'] },
    { id: 'gozo', name: 'Gozo', guestsIncluded: 120, maxGuests: 200, base: 2600000, perGuest: 9000, featured: true, includes: ['Two superyachts', 'Fortress venue, fireworks, headline band'] },
    { id: 'malta', name: 'Malta', guestsIncluded: 200, maxGuests: 400, base: 6400000, perGuest: 12000, includes: ['Hotel buy-out, private jet handling', 'International headline artist'] },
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

// the wedding occupies `days` consecutive dates starting at `date`
export const span = (date) => [...Array(CONFIG.days)].map((_, i) => new Date(Date.parse(date + 'T12:00:00Z') + i * 864e5).toISOString().slice(0, 10));

export function quote({ date, packageId, guests, addons = [] }) {
  const pkg = CONFIG.packages.find((p) => p.id === packageId);
  if (!pkg) return null;
  const g = Math.max(10, Math.min(pkg.maxGuests, parseInt(guests, 10) || pkg.guestsIncluded));
  const m = date ? CONFIG.season[new Date(date + 'T12:00:00Z').getUTCMonth()] : 1;
  const lines = [{ label: `${pkg.name} package, ${pkg.guestsIncluded} guests`, amount: pkg.base * m }];
  const extra = Math.max(0, g - pkg.guestsIncluded);
  if (extra) lines.push({ label: `${extra} additional guests`, amount: extra * pkg.perGuest * m });
  const valid = addons.filter((id) => CONFIG.addons.some((a) => a.id === id));
  for (const id of valid) {
    const a = CONFIG.addons.find((x) => x.id === id);
    lines.push({ label: a.name + (a.unit === 'perGuest' ? ` × ${g}` : ''), amount: a.unit === 'perGuest' ? a.price * g : a.price });
  }
  const total = Math.round(lines.reduce((s, l) => s + l.amount, 0));
  return { packageId: pkg.id, guests: g, addons: valid, seasonMultiplier: m, lines, total, deposit: Math.round(total * CONFIG.depositPct) };
}
