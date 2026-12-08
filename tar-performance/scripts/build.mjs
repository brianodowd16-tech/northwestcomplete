// Builds the site into dist/: fills in business details and prices, wraps pages in
// the layout, minifies + fingerprints CSS/JS, and writes the sitemap and robots.txt.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';
import { minify } from 'html-minifier-terser';
import { BUSINESS } from '../lib/business.mjs';
import { SERVICES, ALLOW_PAY_LATER } from '../lib/catalogue.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(root, 'src');
const DIST = path.join(root, 'dist');

const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const euro = n => `€${Number.isInteger(n) ? n : n.toFixed(2)}`;

// ---------- Derived business values ----------
const b = BUSINESS;
const time = t => t.replace(/^0/, '');
const address = [b.street, b.town, b.county, b.eircode].filter(Boolean).join(', ');
const biz = {
  ...b,
  siteUrl: b.siteUrl.replace(/\/+$/, ''),
  hoursText: [...b.hours.map(h => `${h.days} ${time(h.opens)}–${time(h.closes)}`), b.closedNote].filter(Boolean).join(' · '),
  hoursShort: `Open ${b.hours[0].days.split('–')[0]}–${b.hours.at(-1).days.split('–').at(-1)}`,
  directionsUrl: `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`${b.name}, ${address}`)}`,
};

// ---------- Price list & booking options (from the catalogue) ----------
function priceTag(s) {
  if (s.kind === 'full') return `${euro(s.payNow)}`;
  const main = s.from ? `from ${euro(s.from)}` : 'Quote';
  return `${main}<small>${euro(s.payNow)} deposit</small>`;
}
const listed = SERVICES.filter(s => !s.hidden);
const serviceRows = listed.map(s => `
          <li class="price-row">
            <div><h3>${esc(s.name)}</h3><p>${esc(s.blurb)}</p></div>
            <p class="price-tag">${priceTag(s)}</p>
            <a href="#book" class="btn btn-primary btn-sm" data-service="${s.id}" aria-label="Book ${esc(s.name)}">Book</a>
          </li>`).join('');
const serviceOptions = SERVICES.map(s => {
  const price = !s.payNow ? '' : s.kind === 'full' ? ` – ${euro(s.payNow)}` : ` – ${euro(s.payNow)} deposit`;
  return `              <option value="${s.id}" data-pay="${s.payNow}" data-kind="${s.kind}">${esc(s.name + price)}</option>`;
}).join('\n');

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
      ...(b.eircode && { postalCode: b.eircode }),
      addressCountry: 'IE',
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
    serviceOptions,
    allowPayLater: String(ALLOW_PAY_LATER),
    'page.title': esc(meta.title),
    'page.description': esc(meta.description),
    'page.path': meta.path,
    'page.robots': meta.robots || 'index, follow',
    'page.bodyClass': meta.bodyClass || '',
    'page.head': meta.schema ? schema() : '',
  };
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
fs.writeFileSync(path.join(DIST, 'robots.txt'), `User-agent: *\nDisallow: /api/\nDisallow: /payment/\nDisallow: /thanks/\n\nSitemap: ${biz.siteUrl}/sitemap.xml\n`);
fs.writeFileSync(path.join(DIST, 'site.webmanifest'), JSON.stringify({
  name: b.name, short_name: 'TAR', start_url: '/', display: 'standalone',
  background_color: '#0b0b0c', theme_color: '#0b0b0c',
  icons: [
    { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
    { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
  ],
}));

const size = f => fs.statSync(path.join(DIST, f)).size;
console.log(`Built ${pages.length} pages → dist/`);
for (const out of Object.values(assetMap)) console.log(`  ${out}  ${(size(out) / 1024).toFixed(1)} KB`);
console.log(`  /index.html  ${(size('index.html') / 1024).toFixed(1)} KB`);
