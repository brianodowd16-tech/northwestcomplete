// Local preview: serves dist/ and runs the payment functions, like Netlify does.
// Bookings and members are kept in memory (Netlify Blobs on the live site).
//   npm start            → http://localhost:8888
// Note: myPOS only calls back to a public https URL, so the payment *notification*
// can't reach your laptop – test that part on a Netlify deploy preview.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import checkout, { config as checkoutCfg } from '../netlify/functions/checkout.mjs';
import notify, { config as notifyCfg } from '../netlify/functions/mypos-notify.mjs';
import ret from '../netlify/functions/mypos-return.mjs';
import availability, { config as availCfg } from '../netlify/functions/availability.mjs';
import schedule, { config as scheduleCfg } from '../netlify/functions/schedule.mjs';
import member from '../netlify/functions/member.mjs';
import invite, { config as inviteCfg } from '../netlify/functions/invite.mjs';

const DIST = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist');
const PORT = Number(process.env.PORT) || 8888;
// Same Content-Security-Policy as production, so anything it would block shows up here too.
const CSP = /Content-Security-Policy = "([^"]+)"/.exec(fs.readFileSync(path.join(DIST, '..', 'netlify.toml'), 'utf8'))[1];
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.xml': 'application/xml', '.txt': 'text/plain', '.webmanifest': 'application/manifest+json' };

async function toRequest(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const body = chunks.length ? Buffer.concat(chunks) : undefined;
  return new Request(`http://localhost:${PORT}${req.url}`, { method: req.method, headers: req.headers, body: req.method === 'GET' ? undefined : body });
}

async function send(res, response) {
  res.writeHead(response.status, Object.fromEntries(response.headers));
  res.end(Buffer.from(await response.arrayBuffer()));
}

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  try {
    if (url.pathname === checkoutCfg.path) return send(res, await checkout(await toRequest(req)));
    if (url.pathname === notifyCfg.path) return send(res, await notify(await toRequest(req)));
    if (url.pathname === availCfg.path) return send(res, await availability(await toRequest(req)));
    if (url.pathname === scheduleCfg.path) return send(res, await schedule(await toRequest(req)));
    if (url.pathname === inviteCfg.path) return send(res, await invite(await toRequest(req)));
    const mm = /^\/api\/member(?:\/([a-z]+))?$/.exec(url.pathname);
    if (mm) return send(res, await member(await toRequest(req), { params: { action: mm[1] } }));
    const m = /^\/api\/mypos\/return\/(ok|cancel)$/.exec(url.pathname);
    if (m) return send(res, await ret(await toRequest(req), { params: { status: m[1] } }));

    let file = path.join(DIST, decodeURIComponent(url.pathname));
    if (!file.startsWith(DIST)) throw new Error('bad path');
    if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
    if (!fs.existsSync(file)) {
      res.writeHead(404, { 'content-type': TYPES['.html'] });
      return res.end(fs.readFileSync(path.join(DIST, '404.html')));
    }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'content-security-policy': CSP });
    fs.createReadStream(file).pipe(res);
  } catch (err) {
    console.error(err);
    res.writeHead(500).end('Server error');
  }
}).listen(PORT, () => {
  console.log(`Preview: http://localhost:${PORT}`);
  if (!process.env.SITE_URL) console.log('Note: myPOS rejects http://localhost callback URLs, so "Pay" will show E_INVALID_PARAMS locally.\n      Run with SITE_URL=https://example.com to reach the sandbox card page, or test on a Netlify deploy preview.');
});
