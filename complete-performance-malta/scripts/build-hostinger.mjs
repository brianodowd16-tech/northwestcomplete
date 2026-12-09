// Builds the Hostinger upload: dist-hostinger/
//   public_html/   → upload into your domain's public_html (site + PHP API + .htaccess)
//   cp-private/    → upload NEXT TO public_html; rename config.sample.php to config.php and fill it in
//   complete-performance-hostinger.zip  → both folders, for hPanel File Manager → Upload → Extract
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as C from '../lib/catalogue.mjs';
import { BUSINESS } from '../lib/business.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'dist-hostinger');
const PUB = path.join(OUT, 'public_html');

execFileSync(process.execPath, [path.join(ROOT, 'scripts/build.mjs')], { stdio: 'inherit', env: process.env });

fs.rmSync(OUT, { recursive: true, force: true });
fs.cpSync(path.join(ROOT, 'dist'), PUB, { recursive: true });
fs.cpSync(path.join(ROOT, 'hostinger/api'), path.join(PUB, 'api'), { recursive: true });

// The PHP server reads prices and rules from the same catalogue as the website.
const catalogue = {
  business: BUSINESS, services: C.SERVICES, plans: C.PLANS, currency: C.CURRENCY, capacity: C.CAPACITY,
  leadDays: C.LEAD_DAYS, windowDays: C.WINDOW_DAYS, maxCars: C.MAX_CARS, extraCarShare: C.EXTRA_CAR_SHARE,
  annualMonths: C.ANNUAL_MONTHS, friendFirstDiscount: C.FRIEND_FIRST_DISCOUNT, referrerReward: C.REFERRER_REWARD,
  renewalRetries: C.RENEWAL_RETRIES, renewalRetryDays: C.RENEWAL_RETRY_DAYS,
};
fs.writeFileSync(path.join(PUB, 'api/_lib/catalogue.json'), JSON.stringify(catalogue, null, 1));
fs.writeFileSync(path.join(PUB, 'api/_lib/.htaccess'), 'Require all denied\n');
fs.writeFileSync(path.join(PUB, 'api/cron/.htaccess'), 'Require all denied\n');

const csp = /Content-Security-Policy = "([^"]+)"/.exec(fs.readFileSync(path.join(ROOT, 'netlify.toml'), 'utf8'))[1];
fs.writeFileSync(path.join(PUB, '.htaccess'), fs.readFileSync(path.join(ROOT, 'hostinger/htaccess.tpl'), 'utf8').replace('{{CSP}}', csp));

const priv = path.join(OUT, 'cp-private');
fs.mkdirSync(priv, { recursive: true });
fs.copyFileSync(path.join(ROOT, 'hostinger/config.sample.php'), path.join(priv, 'config.sample.php'));
fs.writeFileSync(path.join(priv, '.htaccess'), 'Require all denied\n');

execFileSync('zip', ['-qr', 'complete-performance-hostinger.zip', 'public_html', 'cp-private'], { cwd: OUT });
console.log(`Hostinger build → ${path.relative(ROOT, OUT)}/ (public_html, cp-private, complete-performance-hostinger.zip)`);
