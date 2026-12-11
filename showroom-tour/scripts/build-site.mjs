// Builds a standalone static website for one tour, ready to upload to a
// shared host such as Hostinger (contents go straight into public_html).
//   node scripts/build-site.mjs --tour euphoria [--out site/euphoria]
// Output: the folder plus a .zip next to it.
import { execSync } from 'node:child_process';
import { cpSync, existsSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : fallback;
};
const tourId = arg('tour');
if (!tourId || !/^[a-z0-9-]+$/.test(tourId)) throw new Error('Pass --tour <id>');
const tourDir = join(root, 'public/tours', tourId);
if (!existsSync(join(tourDir, 'tour.json'))) throw new Error(`No tour at ${tourDir}`);
const out = resolve(root, arg('out', `site/${tourId}`));

execSync('npx vite build', { cwd: root, stdio: 'inherit' });

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
cpSync(join(root, 'dist/assets'), join(out, 'assets'), { recursive: true });
cpSync(tourDir, join(out, 'tours', tourId), { recursive: true });

const tour = JSON.parse(readFileSync(join(tourDir, 'tour.json'), 'utf8'));
const b = tour.branding ?? {};
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const title = [b.title, b.subtitle].filter(Boolean).join(' · ') || tour.name;
const desc = `Walk through ${tour.name} in 360°.${b.tickets?.url ? ' Get your tickets now.' : ''}`;
const image = b.emblem ? `tours/${tourId}/${b.emblem}` : '';

let html = readFileSync(join(root, 'dist/index.html'), 'utf8');
if (tour.theme?.accent) html = html.replace(/<meta name="theme-color" content="[^"]*"/, `<meta name="theme-color" content="${esc(tour.theme.accent)}"`);
html = html.replace(/<title>[\s\S]*?<\/title>/, `<title>${esc(title)}</title>`);
const head = [
  `<meta name="description" content="${esc(desc)}">`,
  `<meta property="og:title" content="${esc(title)}">`,
  `<meta property="og:description" content="${esc(desc)}">`,
  `<meta property="og:type" content="website">`,
  image && `<meta property="og:image" content="${esc(image)}">`,
  image && `<link rel="icon" href="${esc(image)}">`,
  image && `<link rel="apple-touch-icon" href="${esc(image)}">`,
  `<meta name="twitter:card" content="summary_large_image">`,
  `<script>window.__TOUR_ID__=${JSON.stringify(tourId)}</script>`,
].filter(Boolean).join('\n    ');
html = html.replace('</head>', `    ${head}\n  </head>`);
writeFileSync(join(out, 'index.html'), html);

writeFileSync(join(out, '.htaccess'), `DirectoryIndex index.html
Options -Indexes

<IfModule mod_deflate.c>
  AddOutputFilterByType DEFLATE text/html text/css application/javascript application/json image/svg+xml
</IfModule>

<IfModule mod_expires.c>
  ExpiresActive On
  ExpiresByType text/html "access plus 0 seconds"
  ExpiresByType application/json "access plus 1 hour"
  ExpiresByType text/css "access plus 1 year"
  ExpiresByType application/javascript "access plus 1 year"
  ExpiresByType image/jpeg "access plus 1 month"
  ExpiresByType image/png "access plus 1 month"
</IfModule>
`);

const zip = `${out}.zip`;
rmSync(zip, { force: true });
execSync(`zip -qr ${JSON.stringify(zip)} .`, { cwd: out });
console.log(`Wrote ${out} and ${zip}`);
