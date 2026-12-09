// Builds the app's web layer into www/ (what Capacitor ships inside the iOS app).
//   API_BASE=https://www.completeperformance.mt npm run build
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';
import { DROP_OFF } from '../../lib/catalogue.mjs';
import { BUSINESS } from '../../lib/business.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WWW = path.join(ROOT, 'www');
const API = (process.env.API_BASE || BUSINESS.siteUrl).replace(/\/+$/, '');
const VERSION = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;

fs.rmSync(WWW, { recursive: true, force: true });
fs.mkdirSync(path.join(WWW, 'fonts'), { recursive: true });
await esbuild.build({
  entryPoints: [path.join(ROOT, 'src/app.js')], bundle: true, minify: true, format: 'iife', target: 'safari15',
  outfile: path.join(WWW, 'app.js'), legalComments: 'none',
  define: { __API__: JSON.stringify(API), 'process.env.SITE_URL': 'undefined', 'process.env.URL': 'undefined' },
});
await esbuild.build({ entryPoints: [path.join(ROOT, 'src/app.css')], bundle: false, minify: true, outfile: path.join(WWW, 'app.css') });
const html = fs.readFileSync(path.join(ROOT, 'src/index.html'), 'utf8')
  .replaceAll('{{API}}', API).replaceAll('{{DROP_OFF}}', DROP_OFF).replaceAll('{{VERSION}}', VERSION);
fs.writeFileSync(path.join(WWW, 'index.html'), html);
for (const f of ['cormorant-500.woff2', 'cormorant-600.woff2', 'inter-var.woff2'])
  fs.copyFileSync(path.join(ROOT, '../src/assets/fonts', f), path.join(WWW, 'fonts', f));
console.log(`App web layer → www/  (API ${API}, v${VERSION})`);
