// Builds the site into dist/: fills in business details and prices, wraps pages in
// the layout, minifies + fingerprints CSS/JS, and writes the sitemap and robots.txt.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';
import { minify } from 'html-minifier-terser';
import { BUSINESS } from '../lib/business.mjs';
import { SERVICES, PLANS, DROP_OFF, MAX_CARS, EXTRA_CAR_SHARE, ANNUAL_MONTHS, FRIEND_FIRST_DISCOUNT, REFERRER_REWARD, findService, planPrice } from '../lib/catalogue.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(root, 'src');
const DIST = path.join(root, 'dist');

const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const euro = n => `€${n.toLocaleString('en-GB', { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 })}`;

// ---------- Derived business values ----------
const b = BUSINESS;
const time = t => t.replace(/^0/, '');
const address = [b.street, b.town, b.county, b.postcode].filter(Boolean).join(', ');
const biz = {
  ...b,
  siteUrl: b.siteUrl.replace(/\/+$/, ''),
  hoursText: [...b.hours.map(h => `${h.days} ${time(h.opens)}–${time(h.closes)}`), b.closedNote].filter(Boolean).join(' · '),
  hoursShort: `Open ${b.hours[0].days.split('–')[0]}–${b.hours.at(-1).days.split('–').at(-1)}`,
  addressLine: address,
  directionsUrl: `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`${b.name}, ${address}`)}`,
};

// ---------- Price list (from the catalogue) ----------
function priceTag(s) {
  if (s.kind === 'full') return euro(s.payNow);
  return s.from ? `from ${euro(s.from)}<small>${euro(s.payNow)} deposit</small>` : `${euro(s.payNow)}<small>deposit</small>`;
}
const listed = SERVICES;
const serviceRows = listed.map(s => `
          <li class="price-row">
            <div><h3>${esc(s.name)}</h3><p>${esc(s.blurb)}</p></div>
            <p class="price-tag">${priceTag(s)}</p>
            <button type="button" class="btn btn-line btn-sm" data-service="${s.id}" aria-label="Book ${esc(s.name)}">Book</button>
          </li>`).join('');

// ---------- Membership cards (prices shown for 1 car, monthly; the page updates them live) ----------
const count = (n, name) => `${n} ${name.toLowerCase()}${n > 1 && !name.endsWith('s') ? 's' : ''}`;
const planCards = PLANS.map(p => {
  const price = planPrice(p);
  const items = Object.entries(p.includes).map(([id, n]) => `<li data-include="${id}" data-per-car="${n}">${esc(count(n, findService(id).name))}</li>`).join('');
  return `
          <article class="plan${p.featured ? ' plan-featured' : ''}" data-plan="${p.id}">
            <h3>${esc(p.name)}</h3>
            <p class="plan-price"><span data-amount>${euro(price.monthly)}</span><small data-per>/ month</small></p>
            <p class="plan-sub" data-sub>1 car, billed monthly</p>
            <ul class="plan-list">${items}</ul>
            <button type="button" class="btn ${p.featured ? 'btn-gold' : 'btn-line'} btn-block" data-join="${p.id}">Join</button>
          </article>`;
}).join('');

const pricingJson = JSON.stringify({
  plans: Object.fromEntries(PLANS.map(p => [p.id, { name: p.name, monthly: p.monthly, includes: p.includes }])),
  services: Object.fromEntries(SERVICES.map(s => [s.id, s.name])),
  maxCars: MAX_CARS, extraCarShare: EXTRA_CAR_SHARE, annualMonths: ANNUAL_MONTHS, friendDiscount: FRIEND_FIRST_DISCOUNT,
}).replace(/</g, '\\u003c');
const bookDialog = fs.readFileSync(path.join(SRC, '_partials', 'book-dialog.html'), 'utf8');

// ---------- Structured data for Google (local business) ----------
function schema() {
  const data = {
    '@context': 'https://schema.org',
    '@type': 'AutoRepair',
    name: b.name,
    url: `${biz.siteUrl}/`,
    image: `${biz.siteUrl}/og-image.jpg`,
    logo: `${biz.siteUrl}/icon-512.png`,
    telephone: b.phoneIntl,
    email: b.email,
    priceRange: '€€',
    address: {
      '@type': 'PostalAddress',
      streetAddress: b.street,
      addressLocality: b.town,
      addressRegion: b.county,
      ...(b.postcode && { postalCode: b.postcode }),
      addressCountry: b.country,
    },
    geo: { '@type': 'GeoCoordinates', latitude: b.geo.lat, longitude: b.geo.lng },
    openingHoursSpecification: b.hours.map(h => ({ '@type': 'OpeningHoursSpecification', dayOfWeek: h.schema, opens: h.opens, closes: h.closes })),
    areaServed: b.areaServed.map(name => ({ '@type': 'Place', name })),
    paymentAccepted: 'Cash, Credit Card, Debit Card',
    currenciesAccepted: 'EUR',
    ...(b.social.length && { sameAs: b.social }),
    hasOfferCatalog: {
      '@type': 'OfferCatalog',
      name: 'Services',
      itemListElement: listed.map(s => ({
        '@type': 'Offer',
        itemOffered: { '@type': 'Service', name: s.name, description: s.blurb },
        ...(s.kind === 'full' && { price: s.payNow.toFixed(2), priceCurrency: 'EUR' }),
      })),
    },
  };
  return `  <script type="application/ld+json">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>`;
}

// ---------- Templating ----------
function render(template, vars) {
  return template.replace(/\{\{([\w.-]+)\}\}/g, (m, key) => {
    if (key.startsWith('biz.')) {
      const v = biz[key.slice(4)];
      return v === undefined ? m : esc(v);
    }
    return key in vars ? vars[key] : m;
  });
}

function readPage(file) {
  const raw = fs.readFileSync(file, 'utf8');
  const fm = /^---\s*\n([\s\S]*?)\n---\s*\n/.exec(raw);
  if (!fm) throw new Error(`${file}: missing front matter`);
  return { meta: JSON.parse(fm[1]), body: raw.slice(fm[0].length) };
}

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? walk(p) : [p];
  });
}

const hashName = (name, content) => {
  const h = crypto.createHash('sha256').update(content).digest('hex').slice(0, 10);
  const ext = path.extname(name);
  return `${name.slice(0, -ext.length)}.${h}${ext}`;
};

// ---------- Build ----------
fs.rmSync(DIST, { recursive: true, force: true });
fs.mkdirSync(path.join(DIST, 'assets'), { recursive: true });

// Static root files and fonts are copied as-is.
fs.cpSync(path.join(SRC, 'static'), DIST, { recursive: true });
fs.cpSync(path.join(SRC, 'assets', 'fonts'), path.join(DIST, 'assets', 'fonts'), { recursive: true });

// CSS and JS: minified, then fingerprinted so browsers can cache them for a year.
const assetMap = {};
for (const [name, loader] of [['styles.css', 'css'], ['main.js', 'js']]) {
  const source = fs.readFileSync(path.join(SRC, 'assets', name), 'utf8');
  const { code } = await esbuild.transform(source, { loader, minify: true, target: ['es2020', 'safari14'], legalComments: 'none' });
  const out = hashName(name, code);
  fs.writeFileSync(path.join(DIST, 'assets', out), code);
  assetMap[`/assets/${name}`] = `/assets/${out}`;
}

const layout = fs.readFileSync(path.join(SRC, '_partials', 'layout.html'), 'utf8');
const today = new Date().toLocaleDateString('en-IE', { day: 'numeric', month: 'long', year: 'numeric' });
const pages = walk(SRC).filter(f => f.endsWith('.html') && !f.includes(`${path.sep}_partials${path.sep}`) && !f.includes(`${path.sep}static${path.sep}`));
const sitemap = [];

for (const file of pages) {
  const { meta, body } = readPage(file);
  const vars = {
    year: String(new Date().getFullYear()),
    today,
    serviceRows,
    planCards,
    pricingJson,
    maxCars: String(MAX_CARS),
    extraCarOff: `${Math.round((1 - EXTRA_CAR_SHARE) * 100)}%`,
    rewardTextCap: (t => t[0].toUpperCase() + t.slice(1))(Object.entries(REFERRER_REWARD).map(([id, n]) => count(n, findService(id).name)).join(', ')),
    rewardText: Object.entries(REFERRER_REWARD).map(([id, n]) => count(n, findService(id).name)).join(', '),
    dropOff: DROP_OFF,
    'page.title': esc(meta.title),
    'page.description': esc(meta.description),
    'page.path': meta.path,
    'page.robots': meta.robots || 'index, follow',
    'page.bodyClass': meta.bodyClass || '',
    'page.head': meta.schema ? schema() : '',
    bookDialog: '',
  };
  vars.bookDialog = render(bookDialog, vars);
  vars.content = render(body, vars);
  let html = render(layout, vars);
  for (const [from, to] of Object.entries(assetMap)) html = html.replaceAll(from, to);

  const leftover = html.match(/\{\{[^}]+\}\}/g);
  if (leftover) throw new Error(`${path.relative(SRC, file)}: unfilled placeholders ${[...new Set(leftover)].join(', ')}`);

  html = await minify(html, {
    collapseWhitespace: true,
    conservativeCollapse: true,
    removeComments: true,
    removeRedundantAttributes: true,
    minifyJS: false,
    minifyCSS: false,
  });

  const rel = path.relative(SRC, file);
  fs.mkdirSync(path.dirname(path.join(DIST, rel)), { recursive: true });
  fs.writeFileSync(path.join(DIST, rel), html);
  if (!meta.robots?.includes('noindex')) sitemap.push(meta.path);
}

fs.writeFileSync(path.join(DIST, 'sitemap.xml'),
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${
    sitemap.sort().map(p => `  <url><loc>${biz.siteUrl}${p}</loc></url>`).join('\n')}\n</urlset>\n`);
fs.writeFileSync(path.join(DIST, 'robots.txt'), `User-agent: *\nDisallow: /api/\nDisallow: /payment/\n\nSitemap: ${biz.siteUrl}/sitemap.xml\n`);
fs.writeFileSync(path.join(DIST, 'site.webmanifest'), JSON.stringify({
  name: b.name, short_name: 'Complete', start_url: '/', display: 'standalone',
  background_color: '#0c0c0c', theme_color: '#0c0c0c',
  icons: [
    { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
    { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
  ],
}));

const size = f => fs.statSync(path.join(DIST, f)).size;
console.log(`Built ${pages.length} pages → dist/`);
for (const out of Object.values(assetMap)) console.log(`  ${out}  ${(size(out) / 1024).toFixed(1)} KB`);
console.log(`  /index.html  ${(size('index.html') / 1024).toFixed(1)} KB`);
