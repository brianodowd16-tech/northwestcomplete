// End-to-end tests of the Hostinger (PHP) server: runs `php -S` on the built
// dist-hostinger/public_html with the same rewrites as .htaccess, and talks to it
// over HTTP exactly like the website, the iOS app and myPOS do.
// Needs: npm run build:hostinger, and PHP 8.1+ on PATH.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { sign, verify } from '../../lib/mypos.mjs';
import { PLANS, planPrice } from '../../lib/catalogue.mjs';
import { bookableDays } from '../../lib/schedule.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PUB = path.join(ROOT, 'dist-hostinger/public_html');
const PORT = 8790 + Math.floor(Math.random() * 100);
const BASE = `http://127.0.0.1:${PORT}`;

// Our stand-in myPOS store: its key signs requests, its "certificate" verifies myPOS callbacks.
const store = crypto.generateKeyPairSync('rsa', { modulusLength: 1024 });
const myposKey = crypto.generateKeyPairSync('rsa', { modulusLength: 1024 });
const storePriv = store.privateKey.export({ type: 'pkcs1', format: 'pem' });
const storePub = store.publicKey.export({ type: 'spki', format: 'pem' });
const myposPriv = myposKey.privateKey.export({ type: 'pkcs1', format: 'pem' });
const myposPub = myposKey.publicKey.export({ type: 'spki', format: 'pem' });
const SID = '123456';
const pack = Buffer.from(JSON.stringify({ sid: SID, cn: '40000000001', pk: storePriv, pc: myposPub, idx: 3 })).toString('base64');

let dir, php, mock, mockReply;
const phpArray = o => `[${Object.entries(o).map(([k, v]) => `'${k}' => '${String(v).replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`).join(', ')}]`;
const env = () => ({ ...process.env, CP_CONFIG: path.join(dir, 'config.php') });

before(async () => {
  assert.ok(fs.existsSync(PUB), 'run npm run build:hostinger first');
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cp-php-'));
  // A fake myPOS endpoint for stored-card renewals.
  mock = http.createServer((req, res) => {
    let body = '';
    req.on('data', c => (body += c)).on('end', () => {
      const f = new URLSearchParams(body);
      const reply = mockReply(f);
      reply.Signature = sign(Object.values(reply).map(String), myposPriv);
      res.end(JSON.stringify(reply));
    });
  }).listen(0);
  const mockUrl = `http://127.0.0.1:${mock.address().port}/`;
  fs.writeFileSync(path.join(dir, 'config.php'), `<?php return ${phpArray({
    mode: 'test', mypos_config_pack: pack, site_url: 'https://cp.example', member_secret: 'test-secret', owner_key: 'owner-key-123',
    data_dir: path.join(dir, 'data'), mypos_url: mockUrl,
  })};`);
  php = spawn('php', ['-S', `127.0.0.1:${PORT}`, '-t', PUB, path.join(ROOT, 'hostinger/router.php')], { env: env(), stdio: 'ignore' });
  for (let i = 0; i < 50; i++) {
    try { await fetch(`${BASE}/robots.txt`); return; } catch { await new Promise(r => setTimeout(r, 100)); }
  }
  throw new Error('php -S did not start');
});
after(() => { php?.kill(); mock?.close(); fs.rmSync(dir, { recursive: true, force: true }); });

const postJson = (p, body) => fetch(BASE + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
const fieldsOf = async res => Object.fromEntries((await res.json()).fields);
function notify(fields) {
  const pairs = Object.entries(fields);
  pairs.push(['Signature', sign(pairs.map(p => p[1]), myposPriv)]);
  return fetch(`${BASE}/api/mypos/notify`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(pairs).toString() });
}
const paid = (OrderID, Amount, extra = {}) => notify({
  IPCmethod: 'IPCPurchaseNotify', SID, Amount, Currency: 'EUR', OrderID, IPC_Trnref: '777',
  CustomerEmail: 'ceo@example.com', CustomerPhone: '+35699000000', CustomerFirstNames: 'Ann', CustomerFamilyName: 'Borg', ...extra,
});
const day = bookableDays()[0];
const ymd = day.replace(/-/g, '');

test('checkout: PHP signs exactly like myPOS expects, prices from the catalogue', async () => {
  const res = await postJson('/api/checkout', { service: 'full-valet', day, amount: '0.01' });
  assert.equal(res.status, 200);
  const list = (await res.clone().json()).fields;
  const [name, sig] = list.at(-1);
  assert.equal(name, 'Signature');
  assert.ok(verify(list.slice(0, -1).map(f => f[1]), sig, storePub), 'PHP signature verifies in Node');
  const f = Object.fromEntries(list);
  assert.deepEqual([f.Amount, f.SID, f.KeyIndex, f.CardTokenRequest, f.PaymentParametersRequired], ['720.00', SID, '3', '0', '2']);
  assert.match(f.OrderID, new RegExp(`^CP-FULL-VALET-${ymd}-[A-F0-9]{8}$`));
  assert.equal(f.URL_Notify, 'https://cp.example/api/mypos/notify');
  assert.equal((await postJson('/api/checkout', { service: 'tyres', day: '2020-01-01' })).status, 422);
  assert.equal((await postJson('/api/checkout', { plan: 'signature', cars: 9 })).status, 422);
});

test('membership prices match the website for every plan, car count and billing', async () => {
  for (const p of PLANS) for (const cars of [1, 2, 3, 4]) for (const billing of ['month', 'year']) {
    const f = await fieldsOf(await postJson('/api/checkout', { plan: p.id, cars, billing }));
    assert.equal(f.Amount, planPrice(p, { cars, billing }).charge.toFixed(2), `${p.id} ${cars} ${billing}`);
    assert.equal(f.CardTokenRequest, '2');
  }
});

test('app payment page posts the signed form to myPOS and returns to the app', async () => {
  const res = await fetch(`${BASE}/api/pay?plan=concierge&cars=2&billing=year`);
  const html = await res.text();
  assert.match(html, /<form id="f" method="post" action="http:\/\/127\.0\.0\.1:\d+\/"/);
  assert.match(html, /name="Amount" value="11000\.00"/);
  assert.match(html, /name="URL_OK" value="https:\/\/cp\.example\/api\/mypos\/return\/ok\?app=1"/);
  const bad = await fetch(`${BASE}/api/pay?plan=nope`);
  assert.equal(bad.status, 422);
  assert.match(await bad.text(), /completeperformance:\/\/home/);
});

test('notify: forged and under-paid payments are refused; bookings fill the day', async () => {
  const target = bookableDays().at(-1).replace(/-/g, '');
  const forgedBody = new URLSearchParams([['IPCmethod', 'IPCPurchaseNotify'], ['SID', SID], ['Amount', '720.00'], ['Currency', 'EUR'], ['OrderID', `CP-FULL-VALET-${target}-AA`], ['Signature', sign(['x'], myposPriv)]]);
  const forged = await fetch(`${BASE}/api/mypos/notify`, { method: 'POST', body: forgedBody });
  assert.equal(forged.status, 400);
  assert.equal((await paid(`CP-FULL-VALET-${target}-CHEAP`, '7.20')).status, 400);

  for (let i = 0; i < 3; i++) {
    const r = await paid(`CP-MINI-VALET-${target}-N${i}`, '240.00');
    assert.equal(await r.text(), 'OK');
  }
  assert.equal(await (await paid(`CP-MINI-VALET-${target}-N0`, '240.00')).text(), 'OK', 'retry is not double-booked');
  const full = await paid(`CP-FULL-VALET-${target}-LATE`, '720.00');
  assert.equal(full.status, 409);
  const avail = await (await fetch(`${BASE}/api/availability?service=full-valet`)).json();
  assert.equal(avail.days.find(d => d.date.replace(/-/g, '') === target).full, true);
  const ws = await (await fetch(`${BASE}/api/availability?service=tyres`)).json();
  assert.equal(ws.days.find(d => d.date.replace(/-/g, '') === target).full, false);
  assert.match(await (await postJson('/api/checkout', { service: 'mini-valet', day: bookableDays().at(-1) })).text(), /booked up/);

  const sched = await (await fetch(`${BASE}/api/schedule?key=owner-key-123`)).text();
  assert.match(sched, /Ann Borg/);
  assert.equal((await fetch(`${BASE}/api/schedule?key=wrong`)).status, 404);
});

test('membership lifecycle: join, invite a friend, book, cancel, delete', async () => {
  const id = 'ABCDEF000001';
  assert.equal((await paid(`CP-SUB-SIGNATURE-${id}-1M-X-11112222`, '390.00')).status, 400, 'card must be stored');
  assert.equal(await (await paid(`CP-SUB-SIGNATURE-${id}-1M-X-11112222`, '390.00', { CardToken: 'TOK1', PAN: '4242' })).text(), 'OK');

  const ret = await fetch(`${BASE}/api/mypos/return/ok`, { method: 'POST', body: `OrderID=CP-SUB-SIGNATURE-${id}-1M-X-11112222`, redirect: 'manual' });
  const loc = ret.headers.get('location');
  assert.match(loc, new RegExp(`^/member/\\?m=${id}\\.[A-Za-z0-9_-]{22}&welcome=1$`));
  const m = new URL(loc, BASE).searchParams.get('m');
  const appRet = await (await fetch(`${BASE}/api/mypos/return/ok?app=1`, { method: 'POST', body: `OrderID=CP-SUB-SIGNATURE-${id}-1M-X-11112222` })).text();
  assert.ok(appRet.includes(`completeperformance://member?m=${m}&amp;welcome=1`));

  let v = await (await fetch(`${BASE}/api/member?m=${m}`)).json();
  assert.deepEqual([v.plan.name, v.status, v.cardLast4, v.credits[0].left], ['Signature', 'active', '4242', 2]);
  assert.ok(v.days['mini-valet'].length > 5);
  const invite = new URL(v.invite).searchParams.get('invite');
  assert.deepEqual(await (await fetch(`${BASE}/api/invite?invite=${invite}`)).json(), { valid: true });

  // Friend joins with the invite: half the first month, inviter gets a full valet.
  const f = await fieldsOf(await postJson('/api/checkout', { plan: 'concierge', invite }));
  assert.equal(f.Amount, '340.00');
  assert.ok(f.OrderID.includes(`-1M-${id}-`));
  assert.equal(await (await paid(f.OrderID, '340.00', { CardToken: 'TOK2' })).text(), 'OK');
  v = await (await fetch(`${BASE}/api/member?m=${m}`)).json();
  assert.equal(v.referrals, 1);
  assert.equal(v.credits.find(c => c.id === 'full-valet').left, 1);

  const d = bookableDays()[1];
  for (let i = 0; i < 2; i++) assert.equal((await postJson('/api/member/book', { m, service: 'mini-valet', day: d })).status, 200);
  const none = await postJson('/api/member/book', { m, service: 'mini-valet', day: d });
  assert.equal(none.status, 422);
  assert.match((await none.json()).error, /No mini valet left/);
  v = await (await fetch(`${BASE}/api/member?m=${m}`)).json();
  assert.equal(v.bookings.length, 2);

  assert.equal((await (await postJson('/api/member/cancel', { m })).json()).status, 'cancelled');
  assert.deepEqual(await (await postJson('/api/member/delete', { m })).json(), { deleted: true });
  assert.equal((await fetch(`${BASE}/api/member?m=${m}`)).status, 410);
  const sched = await (await fetch(`${BASE}/api/schedule?key=owner-key-123`)).text();
  assert.ok(!sched.includes('Signature'), 'deleted member is gone from the owner view');
  assert.equal((await fetch(`${BASE}/api/member?m=${id}.forgedforgedforgedforg`)).status, 404);
});

test('renewals (daily cron): charge the stored card, retry, pause', async () => {
  const ok = 'ABCDEF000010', bad = 'ABCDEF000011';
  await paid(`CP-SUB-CONCIERGE-${ok}-2M-X-AAAA0001`, '1100.00', { CardToken: 'GOOD' });
  await paid(`CP-SUB-SIGNATURE-${bad}-1M-X-AAAA0002`, '390.00', { CardToken: 'DECLINE' });
  const charged = [];
  mockReply = f => {
    charged.push([f.get('CardToken'), f.get('Amount')]);
    return f.get('CardToken') === 'DECLINE' ? { IPCmethod: 'IPCIAPurchase', Status: 3, StatusMsg: 'Declined' } : { IPCmethod: 'IPCIAPurchase', Status: 0, IPC_Trnref: '9001' };
  };
  const run = async when => JSON.parse((await promisify(execFile)('php', [path.join(PUB, 'api/cron/renew.php')], { env: { ...env(), CP_NOW: when } })).stdout);
  const inFiveWeeks = new Date(Date.now() + 35 * 864e5).toISOString();
  const res = Object.fromEntries((await run(inFiveWeeks)).map(r => [r.id, r.result]));
  assert.equal(res[ok], 'renewed');
  assert.equal(res[bad], 'failed');
  assert.deepEqual(charged.find(c => c[0] === 'GOOD'), ['GOOD', '1100.00']);

  const data = JSON.parse(fs.readFileSync(path.join(dir, 'data/m', `${bad}.json`)));
  assert.deepEqual([data.status, data.failedAttempts], ['past_due', 1]);
  const good = JSON.parse(fs.readFileSync(path.join(dir, 'data/m', `${ok}.json`)));
  assert.equal(good.payments.length, 2);
  assert.deepEqual(good.credits, { 'full-valet': 2, 'mini-valet': 2 });

  let later = Date.now() + 35 * 864e5;
  for (let i = 0; i < 3; i++) { later += 4 * 864e5; await run(new Date(later).toISOString()); }
  const paused = JSON.parse(fs.readFileSync(path.join(dir, 'data/m', `${bad}.json`)));
  assert.equal(paused.failedAttempts, 4);
  assert.equal(paused.nextChargeAt.slice(0, 4), '9999');
});

test('private code and data are never served', async () => {
  assert.equal((await fetch(`${BASE}/api/_lib/lib.php`)).status, 403);
  assert.equal((await fetch(`${BASE}/api/cron/renew.php`)).status, 403);
  const ht = fs.readFileSync(path.join(PUB, '.htaccess'), 'utf8');
  assert.match(ht, /RewriteRule \^api\/\(_lib\|cron\)/);
  assert.match(ht, /form-action 'self' https:\/\/www\.mypos\.com/);
  const home = await fetch(`${BASE}/`);
  assert.match(await home.text(), /Tailored to your garage/);
});
