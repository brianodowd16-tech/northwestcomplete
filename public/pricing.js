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
  packages: [
    { id: 'comino', name: 'Comino', tag: 'For up to 90 guests', guestsIncluded: 60, maxGuests: 90, base: 950000, perGuest: 6500,
      includes: ['Three nights in an exclusive-use palazzo hotel', 'A 60 m superyacht and crew for all three days', 'Helicopter and seaplane transfers', 'Skydiving, golf, diving, wakeboarding and fishing for every guest who wants them', 'Spa for the wedding party', 'All food, drink, flowers, music, photography and film', 'Ceremony paperwork and legal registration', 'Brían and the on-site team, start to finish'] },
    { id: 'gozo', name: 'Gozo', tag: 'For up to 200 guests', guestsIncluded: 120, maxGuests: 200, base: 2600000, perGuest: 9000, featured: true,
      includes: ['Everything in Comino', 'Two superyachts with tenders and water toys', 'A fortress or palazzo venue for the wedding day', 'Spa access for every guest', 'Fireworks over the Grand Harbour', 'A headline band for the wedding night'] },
    { id: 'malta', name: 'Malta', tag: 'For up to 400 guests', guestsIncluded: 200, maxGuests: 400, base: 6400000, perGuest: 12000,
      includes: ['Everything in Gozo', 'Hotel buy-out for all guests', 'Private jet handling for you and your guests', 'An international headline artist', 'A personal concierge and gifts for every guest', 'A 24-hour operations team'] },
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
