// Single source of truth for packages, add-ons and pricing (used by browser AND server).
export const CONFIG = {
  brand: 'Complete Weddings',
  currency: 'EUR',
  depositPct: 0.3,
  balanceDueDays: 60,
  dailyCapacity: 1,
  whatsapp: '35699000000',
  packages: [
    { id: 'lagoon', name: 'Lagoon', tag: 'Intimate elopement at sea', guestsIncluded: 12, maxGuests: 30, base: 9500, perGuest: 240,
      includes: ['Private luxury yacht, 6 hours', 'Ceremony at the Blue Lagoon, Comino', 'Officiant & legal paperwork', 'Champagne & canapés on deck', 'Bridal hair & make-up', 'Photographer (4 h)', 'Dedicated planner'] },
    { id: 'riviera', name: 'Riviera', tag: 'Our signature celebration', guestsIncluded: 40, maxGuests: 80, base: 26000, perGuest: 310, featured: true,
      includes: ['Full-day catamaran charter', 'Clifftop or on-deck ceremony', 'Michelin-trained chef, 5-course dinner', 'Open premium bar', 'Couple’s spa morning', 'One adventure of your choice included', 'Photo + film, florals, DJ', 'Planner & on-day coordinator team'] },
    { id: 'grand', name: 'Grand Harbour', tag: 'Three-day superyacht weekend', guestsIncluded: 80, maxGuests: 200, base: 64000, perGuest: 420,
      includes: ['Superyacht for 3 days', 'Welcome party, wedding day & farewell brunch', 'Palazzo reception in Valletta', 'All adventures included for the couple', 'Full spa programme for wedding party', 'Fireworks over the Grand Harbour', 'Luxury transfers & concierge', 'Senior planner from day one'] },
  ],
  addons: [
    { id: 'wakeboard', name: 'Wakeboarding & watersports', desc: 'Pro instructor, tow boat & gear for the whole party', unit: 'flat', price: 950, icon: '🏄' },
    { id: 'diving', name: 'Scuba diving', desc: 'PADI-guided dives at wrecks & caves. Beginners welcome', unit: 'perGuest', price: 120, icon: '🤿' },
    { id: 'fishing', name: 'Big-game fishing charter', desc: 'Half-day tuna & dorado fishing with skipper & crew', unit: 'flat', price: 1600, icon: '🎣' },
    { id: 'spa', name: 'Spa day for guests', desc: 'Massage, hammam & treatments at a 5-star resort spa', unit: 'perGuest', price: 190, icon: '💆' },
    { id: 'villa', name: 'Luxury villa (3 nights)', desc: 'Sea-view villa with pool for the couple', unit: 'flat', price: 4200, icon: '🏛️' },
    { id: 'drone', name: 'Drone film & same-day edit', desc: 'Aerial cinematography, edit shown at your reception', unit: 'flat', price: 1800, icon: '🎬' },
    { id: 'fireworks', name: 'Fireworks display', desc: 'Licensed sea-launched display, 6 minutes', unit: 'flat', price: 3500, icon: '🎆' },
    { id: 'transfers', name: 'Guest transfers', desc: 'Airport & hotel transfers in luxury vans', unit: 'perGuest', price: 45, icon: '🚐' },
  ],
  // month index 0-11 -> multiplier
  season: [0.85, 0.85, 0.9, 1, 1.05, 1.15, 1.2, 1.2, 1.15, 1.05, 0.9, 0.85],
};

export const fmt = (n) => '€' + Math.round(n).toLocaleString('en-IE');

export function quote({ date, packageId, guests, addons = [] }) {
  const pkg = CONFIG.packages.find((p) => p.id === packageId);
  if (!pkg) return null;
  const g = Math.max(2, Math.min(pkg.maxGuests, parseInt(guests, 10) || 2));
  const m = date ? CONFIG.season[new Date(date + 'T12:00:00Z').getUTCMonth()] : 1;
  const lines = [];
  const base = pkg.base * m;
  lines.push({ label: `${pkg.name} package (up to ${pkg.guestsIncluded} guests)`, amount: base });
  const extra = Math.max(0, g - pkg.guestsIncluded);
  if (extra) lines.push({ label: `${extra} additional guests`, amount: extra * pkg.perGuest * m });
  for (const id of addons) {
    const a = CONFIG.addons.find((x) => x.id === id);
    if (!a) continue;
    lines.push({ label: a.name + (a.unit === 'perGuest' ? ` × ${g}` : ''), amount: a.unit === 'perGuest' ? a.price * g : a.price });
  }
  const total = Math.round(lines.reduce((s, l) => s + l.amount, 0));
  const deposit = Math.round(total * CONFIG.depositPct);
  return { packageId: pkg.id, guests: g, addons: addons.filter((id) => CONFIG.addons.some((a) => a.id === id)), seasonMultiplier: m, lines, total, deposit };
}
