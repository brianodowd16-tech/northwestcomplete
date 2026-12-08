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
    { id: 'island', name: 'The Island', tag: 'Three days, exclusively yours', guestsIncluded: 60, maxGuests: 120, base: 950000, perGuest: 6500,
      includes: ['Exclusive-use five-star palazzo for 3 nights', '60 m superyacht at your disposal for all 3 days', 'Helicopter arrival for the couple', 'Welcome dinner, wedding day & farewell brunch', 'Michelin-calibre chef & sommelier team', 'Couture florals, lighting & set design', 'Photography & cinematic film', 'Private planner, concierge & security liaison'] },
    { id: 'archipelago', name: 'The Archipelago', tag: 'Sea, sky and fairways', guestsIncluded: 120, maxGuests: 250, base: 2600000, perGuest: 9000, featured: true,
      includes: ['Everything in The Island', 'Superyacht flotilla with tenders & water toys', 'Helicopter & seaplane transfers for every guest', 'Championship golf day with a touring professional', 'Wakeboarding, diving & big-game fishing programme', 'Full spa takeover for the wedding party', 'Fireworks over the Grand Harbour', 'International headline entertainment'] },
    { id: 'sovereign', name: 'The Sovereign', tag: 'Nothing is out of reach', guestsIncluded: 200, maxGuests: 400, base: 6400000, perGuest: 12000,
      includes: ['Everything in The Archipelago', 'Private takeover of a historic fortress venue', 'Tandem skydive over the Blue Lagoon for the wedding party', 'Private aviation coordination from New York, Dublin, London & Sydney', 'Hotel buy-out for all guests', 'World-class headline performer', 'Bespoke gifting & guest concierge for every guest', 'Dedicated principal, operations director & 24/7 team'] },
  ],
  addons: [
    { id: 'heli', name: 'Helicopter island-hopping', desc: 'Private flights over Malta, Gozo and Comino with lunch on a clifftop', unit: 'perGuest', price: 2400 },
    { id: 'seaplane', name: 'Seaplane arrival', desc: 'Guests arrive on the water by seaplane, champagne waiting on the jetty', unit: 'perGuest', price: 1800 },
    { id: 'skydive', name: 'Tandem skydiving', desc: 'Tandem jumps over the Blue Lagoon with world-champion instructors, filmed in 4K', unit: 'perGuest', price: 3500 },
    { id: 'golf', name: 'Championship golf day', desc: 'Private tee times, touring pro, caddies and a 19th-hole lunch', unit: 'perGuest', price: 1500 },
    { id: 'yacht', name: 'Second superyacht', desc: 'An additional 50 m+ yacht and crew for the full three days', unit: 'flat', price: 380000 },
    { id: 'wakeboard', name: 'Wakeboarding & watersports', desc: 'Pro riders, tow boats, jet skis, eFoils and seabobs on call', unit: 'flat', price: 25000 },
    { id: 'diving', name: 'Wreck & cave diving', desc: 'Private PADI-guided dives in 40 m visibility. Beginners welcome', unit: 'perGuest', price: 1200 },
    { id: 'fishing', name: 'Big-game fishing fleet', desc: 'Sport-fishing boats chasing bluefin tuna, with your catch served at dinner', unit: 'flat', price: 45000 },
    { id: 'spa', name: 'Spa takeover', desc: 'Exclusive use of a five-star resort spa and therapists for all three days', unit: 'flat', price: 85000 },
    { id: 'fireworks', name: 'Grand Harbour fireworks', desc: 'A sea-launched display set to your own score', unit: 'flat', price: 120000 },
    { id: 'headliner', name: 'Headline performer', desc: 'An international artist for your wedding night (from)', unit: 'flat', price: 750000 },
    { id: 'film', name: 'Feature wedding film', desc: 'A director-led film crew, drones and a same-night edit', unit: 'flat', price: 95000 },
  ],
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
  const lines = [{ label: `${pkg.name}, 3 days, ${pkg.guestsIncluded} guests`, amount: pkg.base * m }];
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
