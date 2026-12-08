// Production server for the showroom tours: serves the built site (dist/) and
// runs the myPOS checkout and the shopping assistant. Node 20+.
//
//   npm run build && npm start
//
// Environment (see README "Payments with myPOS"):
//   PUBLIC_URL              https://tour.example.com   (myPOS needs https, no port)
//   MYPOS_SID, MYPOS_WALLET, MYPOS_KEY_INDEX
//   MYPOS_PRIVATE_KEY_FILE  store private key (PEM)      or MYPOS_PRIVATE_KEY
//   MYPOS_PUBLIC_CERT_FILE  myPOS public certificate     or MYPOS_PUBLIC_CERT
//   MYPOS_TEST=1            use the myPOS test checkout
//   ORDER_WEBHOOK_URL       optional: paid orders are POSTed here as JSON
//   ALLOW_PLACEHOLDERS=1    allow placeholder products (testing only)
//   ANTHROPIC_API_KEY       optional: the shopping assistant answers with Claude
//                           (without it the page uses its guided assistant)
//   PORT (8080), DATA_DIR (./data)

import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, statSync, createReadStream } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { purchaseForm, verify } from './mypos.mjs';
import { MAX_CHARS, MAX_TURNS, cleanAnswer, instructions, parseJsonReply } from '../src/consultant-brain.js';

const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const DIST = path.join(ROOT, 'dist');
const DATA = path.resolve(process.env.DATA_DIR ?? path.join(ROOT, 'data'));
const PORT = Number(process.env.PORT ?? 8080);
const PUBLIC_URL = (process.env.PUBLIC_URL ?? `http://localhost:${PORT}`).replace(/\/$/, '');

const pem = (name) => process.env[name] ?? (process.env[`${name}_FILE`] ? readFileSync(process.env[`${name}_FILE`], 'utf8') : null);
export const myposConfig = () => ({
  sid: process.env.MYPOS_SID,
  walletNumber: process.env.MYPOS_WALLET,
  keyIndex: Number(process.env.MYPOS_KEY_INDEX ?? 1),
  privateKey: pem('MYPOS_PRIVATE_KEY'),
  publicCert: pem('MYPOS_PUBLIC_CERT'),
  test: process.env.MYPOS_TEST === '1',
  language: 'EN',
});

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon' };
const COMPRESS = new Set(['.html', '.js', '.css', '.json', '.svg']);
const gzCache = new Map();

// ---------- helpers ----------

function send(res, status, body, headers = {}) {
  res.writeHead(status, { 'X-Content-Type-Options': 'nosniff', ...headers });
  res.end(body);
}
const json = (res, status, obj) => send(res, status, JSON.stringify(obj), { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });

async function readBody(req, limit = 64 * 1024) {
  let size = 0;
  const chunks = [];
  for await (const c of req) {
    size += c.length;
    if (size > limit) throw Object.assign(new Error('Request too large'), { status: 413 });
    chunks.push(c);
  }
  return Buffer.concat(chunks).toString('utf8');
}

const orderFile = (id) => path.join(DATA, 'orders', `${id.replace(/[^\w-]/g, '')}.json`);
async function loadOrder(id) {
  try {
    return JSON.parse(await readFile(orderFile(id), 'utf8'));
  } catch {
    return null;
  }
}
async function saveOrder(order) {
  await mkdir(path.join(DATA, 'orders'), { recursive: true });
  await writeFile(orderFile(order.id), JSON.stringify(order, null, 2));
}

async function loadCatalog(tour) {
  if (!/^[\w-]+$/.test(tour)) return null;
  for (const base of [DIST, path.join(ROOT, 'public')]) {
    const f = path.join(base, 'tours', tour, 'products.json');
    if (existsSync(f)) return JSON.parse(await readFile(f, 'utf8'));
  }
  return null;
}

async function loadTour(tour) {
  for (const base of [DIST, path.join(ROOT, 'public')]) {
    const f = path.join(base, 'tours', tour, 'tour.json');
    if (existsSync(f)) return JSON.parse(await readFile(f, 'utf8'));
  }
  return { nodes: [] };
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// ---------- API ----------

// Shopping assistant. Claude answers when ANTHROPIC_API_KEY is set; otherwise
// 503 tells the page to use its built-in guided assistant.
let anthropic;
const hits = new Map();
function rateLimited(req) {
  const ip = req.socket.remoteAddress ?? '';
  const now = Date.now();
  const recent = (hits.get(ip) ?? []).filter((t) => now - t < 60_000);
  recent.push(now);
  hits.set(ip, recent);
  if (hits.size > 5000) hits.clear();
  return recent.length > 20;
}

async function consult(req, res) {
  if (!process.env.ANTHROPIC_API_KEY) return json(res, 503, { error: 'Assistant offline' });
  if (rateLimited(req)) return json(res, 429, { error: 'Too many messages. Please wait a moment.' });
  const body = JSON.parse(await readBody(req, 32 * 1024));
  const tourId = String(body.tour ?? '');
  const catalog = await loadCatalog(tourId);
  if (!catalog?.consultant) return json(res, 400, { error: 'Unknown tour.' });
  const messages = Array.isArray(body.messages) ? body.messages.slice(-MAX_TURNS) : [];
  while (messages.length && messages[0]?.role !== 'user') messages.shift();
  const ok =
    messages.length > 0 &&
    messages.every((m) => (m?.role === 'user' || m?.role === 'assistant') && typeof m.content === 'string' && m.content.trim() && m.content.length <= MAX_CHARS) &&
    messages[0].role === 'user' &&
    messages.at(-1).role === 'user';
  if (!ok) return json(res, 400, { error: 'Bad request' });

  if (!anthropic) {
    const { default: Anthropic } = await import('@anthropic-ai/sdk');
    anthropic = new Anthropic({ maxRetries: 1, timeout: 30_000 });
  }
  try {
    const msg = await anthropic.beta.messages.create({
      model: 'claude-opus-5-5',
      max_tokens: 2000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'low' },
      cache_control: { type: 'ephemeral' },
      system: instructions(catalog, await loadTour(tourId)),
      messages: messages.map((m) => ({ role: m.role, content: m.content })),
    });
    if (msg.stop_reason === 'refusal') return json(res, 200, { reply: "I can't help with that one, but I'd love to help you find something in the shop.", products: [], chips: [] });
    const text = msg.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
    const answer = cleanAnswer(parseJsonReply(text), catalog);
    if (!answer) return json(res, 502, { error: 'No answer' });
    return json(res, 200, answer);
  } catch (err) {
    if (err?.status === 429) return json(res, 429, { error: 'The assistant is busy. Please try again in a moment.' });
    console.error('consult:', err?.status ?? '', err?.message ?? err);
    return json(res, 502, { error: 'Assistant unavailable' });
  }
}

async function checkout(req, res) {
  const body = JSON.parse(await readBody(req));
  const catalog = await loadCatalog(String(body.tour ?? ''));
  if (!catalog) return json(res, 400, { error: 'Unknown tour.' });
  const cfg = myposConfig();
  if (!cfg.sid || !cfg.walletNumber || !cfg.privateKey) return json(res, 503, { error: 'Payments are not set up yet.' });

  const products = new Map(catalog.products.map((p) => [p.sku, p]));
  const lines = [];
  for (const { sku, qty } of body.lines ?? []) {
    const p = products.get(sku);
    const q = Math.floor(Number(qty));
    if (!p || !(q >= 1 && q <= (p.maxQty ?? 50))) return json(res, 400, { error: 'Your cart has an item that is no longer available. Please refresh.' });
    if (p.placeholder && process.env.ALLOW_PLACEHOLDERS !== '1') return json(res, 400, { error: `${p.name} can't be bought online yet.` });
    if (p.inStock === false) return json(res, 400, { error: `${p.name} is out of stock.` });
    lines.push({ sku, name: p.name, qty: q, price: p.price });
  }
  if (!lines.length) return json(res, 400, { error: 'Your cart is empty.' });

  const c = body.customer ?? {};
  const customer = {
    firstName: String(c.firstName ?? '').trim().slice(0, 60),
    lastName: String(c.lastName ?? '').trim().slice(0, 60),
    email: String(c.email ?? '').trim().slice(0, 120),
    phone: String(c.phone ?? '').trim().slice(0, 30),
    address: String(c.address ?? '').trim().slice(0, 200),
    city: String(c.city ?? '').trim().slice(0, 60),
    zip: String(c.zip ?? '').trim().slice(0, 12),
    country: 'MLT',
  };
  if (!customer.firstName || !customer.lastName || !EMAIL.test(customer.email)) return json(res, 400, { error: 'Please enter your name and a valid email address.' });

  const options = catalog.checkout?.fulfilment ?? [{ id: 'collect', label: 'Collect in store', price: 0 }];
  const fulfilment = options.find((o) => o.id === body.fulfilment) ?? options[0];
  if (fulfilment.address && (!customer.address || !customer.city)) return json(res, 400, { error: 'Please enter a delivery address.' });
  if (fulfilment.price) lines.push({ sku: `fulfilment:${fulfilment.id}`, name: fulfilment.label, qty: 1, price: fulfilment.price });

  const id = `${catalog.checkout?.orderPrefix ?? 'ORD'}-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${randomBytes(4).toString('hex').toUpperCase()}`;
  const form = purchaseForm({
    config: { ...cfg, currency: catalog.currency ?? 'EUR' },
    orderId: id,
    lines,
    customer,
    note: fulfilment.label,
    urls: {
      ok: `${PUBLIC_URL}/api/mypos/ok`,
      cancel: `${PUBLIC_URL}/api/mypos/cancel?order=${id}`,
      notify: `${PUBLIC_URL}/api/mypos/notify`,
    },
  });
  await saveOrder({ id, tour: body.tour, status: 'pending', created: new Date().toISOString(), currency: catalog.currency ?? 'EUR', total: form.total, fulfilment: fulfilment.id, lines, customer });
  return json(res, 200, { action: form.action, fields: form.fields, orderId: id });
}

// Server-to-server confirmation from myPOS. Must answer 200 "OK".
async function notify(req, res) {
  const fields = [...new URLSearchParams(await readBody(req)).entries()];
  const data = Object.fromEntries(fields);
  const cfg = myposConfig();
  if (!cfg.publicCert || !verify(fields, cfg.publicCert)) return send(res, 400, 'Invalid signature', { 'Content-Type': 'text/plain' });

  const order = await loadOrder(data.OrderID ?? '');
  if (!order) return send(res, 404, 'Unknown order', { 'Content-Type': 'text/plain' });
  if (Number(data.Amount).toFixed(2) !== order.total || data.Currency !== order.currency) {
    order.status = 'amount_mismatch';
    order.notify = data;
    await saveOrder(order);
    return send(res, 400, 'Amount mismatch', { 'Content-Type': 'text/plain' });
  }
  if (order.status !== 'paid') {
    order.status = 'paid';
    order.paidAt = new Date().toISOString();
    order.payment = { reference: data.IPC_Trnref, pan: data.PAN, paymentType: data.PaymentType, at: data.RequestDateTime };
    await saveOrder(order);
    if (process.env.ORDER_WEBHOOK_URL) {
      fetch(process.env.ORDER_WEBHOOK_URL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(order) }).catch(() => {});
    }
  }
  return send(res, 200, 'OK', { 'Content-Type': 'text/plain' });
}

// The shopper's browser comes back here (POST or GET) and is sent to the tour.
async function backToTour(req, res, outcome) {
  const query = new URL(req.url, PUBLIC_URL).searchParams;
  const body = req.method === 'POST' ? new URLSearchParams(await readBody(req)) : new URLSearchParams();
  const id = body.get('OrderID') ?? query.get('order') ?? '';
  const order = await loadOrder(id);
  const to = new URL('/', PUBLIC_URL);
  if (order) {
    to.searchParams.set('tour', order.tour);
    to.searchParams.set('order', order.id);
  }
  to.searchParams.set('payment', outcome);
  return send(res, 303, '', { Location: to.pathname + to.search });
}

// Status for the confirmation screen; no personal details.
async function orderStatus(res, id) {
  const order = await loadOrder(id);
  if (!order) return json(res, 404, { error: 'Not found' });
  return json(res, 200, { id: order.id, status: order.status, total: order.total, currency: order.currency, fulfilment: order.fulfilment, items: order.lines.length });
}

// ---------- static files ----------

function serveStatic(req, res, pathname) {
  let file = path.join(DIST, decodeURIComponent(pathname));
  if (file !== DIST && !file.startsWith(DIST + path.sep)) return send(res, 403, 'Forbidden');
  if (!existsSync(file) || statSync(file).isDirectory()) file = path.join(DIST, 'index.html');
  if (!existsSync(file)) return send(res, 404, 'Not found');
  const ext = path.extname(file).toLowerCase();
  const headers = { 'Content-Type': TYPES[ext] ?? 'application/octet-stream' };
  // Hashed build assets never change; photos rarely do; pages and data always revalidate.
  if (pathname.startsWith('/assets/')) headers['Cache-Control'] = 'public, max-age=31536000, immutable';
  else if (/\/(panos|tiles|thumbs|plans|brand|products)\//.test(pathname)) headers['Cache-Control'] = 'public, max-age=604800';
  else headers['Cache-Control'] = 'no-cache';
  if (COMPRESS.has(ext) && /\bgzip\b/.test(req.headers['accept-encoding'] ?? '')) {
    const key = `${file}:${statSync(file).mtimeMs}`;
    if (!gzCache.has(key)) gzCache.set(key, gzipSync(readFileSync(file)));
    return send(res, 200, gzCache.get(key), { ...headers, 'Content-Encoding': 'gzip', Vary: 'Accept-Encoding' });
  }
  res.writeHead(200, headers);
  createReadStream(file).pipe(res);
}

export const server = createServer(async (req, res) => {
  const { pathname } = new URL(req.url, PUBLIC_URL);
  try {
    if (pathname === '/api/consult' && req.method === 'POST') return await consult(req, res);
    if (pathname === '/api/checkout' && req.method === 'POST') return await checkout(req, res);
    if (pathname === '/api/mypos/notify' && req.method === 'POST') return await notify(req, res);
    if (pathname === '/api/mypos/ok') return await backToTour(req, res, 'ok');
    if (pathname === '/api/mypos/cancel') return await backToTour(req, res, 'cancel');
    const m = pathname.match(/^\/api\/orders\/([\w-]+)$/);
    if (m && req.method === 'GET') return await orderStatus(res, m[1]);
    if (pathname.startsWith('/api/')) return json(res, 404, { error: 'Not found' });
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Method not allowed');
    return serveStatic(req, res, pathname);
  } catch (err) {
    if (err instanceof SyntaxError) return json(res, 400, { error: 'Bad request' });
    return json(res, err.status ?? 500, { error: err.status ? err.message : 'Something went wrong. Please try again.' });
  }
});

if (import.meta.url === `file://${process.argv[1]}`) {
  server.listen(PORT, () => console.log(`Showroom tour on ${PUBLIC_URL} (port ${PORT})${myposConfig().test ? ' — myPOS TEST mode' : ''}`));
}
