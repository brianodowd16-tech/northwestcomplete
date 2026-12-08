import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { loadConfig, sign, verify, verifyCallback, buildPurchase, money } from '../lib/mypos.mjs';
import { SERVICES, CAPACITY } from '../lib/catalogue.mjs';
import { bookableDays, bookingStore, bookedCounts, parseOrderId, isOpen, todayInIreland, upcomingBookings } from '../lib/schedule.mjs';
import checkout, { validate } from '../netlify/functions/checkout.mjs';
import notify, { checkNotification, recordBooking } from '../netlify/functions/mypos-notify.mjs';
import availability from '../netlify/functions/availability.mjs';
import ret from '../netlify/functions/mypos-return.mjs';

const day = bookableDays()[0];
const ymd = day.replace(/-/g, '');

// A stand-in "myPOS" key pair, so the tests can sign notifications like myPOS does.
const mypos = crypto.generateKeyPairSync('rsa', { modulusLength: 1024 });
const myposPub = mypos.publicKey.export({ type: 'spki', format: 'pem' });
const myposPriv = mypos.privateKey.export({ type: 'pkcs1', format: 'pem' });
const cfg = { ...loadConfig({}), publicCert: myposPub };

function notification(fields) {
  const pairs = Object.entries(fields);
  return [...pairs, ['Signature', sign(pairs.map(p => p[1]), myposPriv)]];
}
const paid = (orderId, amount) => notification({
  IPCmethod: 'IPCPurchaseNotify', SID: cfg.sid, Amount: amount, Currency: 'EUR', OrderID: orderId,
  IPC_Trnref: '813705', RequestSTAN: '000006', RequestDateTime: '2026-12-08 10:39:37',
});

test('sign/verify round trip, and tampering breaks it', () => {
  const values = ['IPCPurchase', '1.4', 'Seán', '20.00'];
  const sig = sign(values, myposPriv);
  assert.ok(verify(values, sig, myposPub));
  assert.ok(!verify(['IPCPurchase', '1.4', 'Seán', '2.00'], sig, myposPub));
  assert.ok(!verify(values, 'garbage', myposPub));
});

test('defaults to the myPOS sandbox in test mode', () => {
  const c = loadConfig({});
  assert.equal(c.mode, 'test');
  assert.equal(c.url, 'https://www.mypos.com/vmp/checkout-test');
  assert.equal(c.sid, '000000000000010');
});

test('live mode refuses to run without real credentials', () => {
  assert.throws(() => loadConfig({ MYPOS_MODE: 'live' }), /live mode needs/);
  const pack = Buffer.from(JSON.stringify({ sid: '000000000000010', cn: '1', pk: 'k', pc: 'c', idx: 1 })).toString('base64');
  assert.throws(() => loadConfig({ MYPOS_MODE: 'live', MYPOS_CONFIG_PACK: pack }), /sandbox credentials/);
});

test('reads the myPOS configuration pack', () => {
  const pack = Buffer.from(JSON.stringify({ sid: '123', cn: '456', pk: '-----BEGIN RSA PRIVATE KEY-----\r\nAAA\r\n-----END RSA PRIVATE KEY-----', pc: 'CERT', idx: 2 })).toString('base64');
  const c = loadConfig({ MYPOS_MODE: 'live', MYPOS_CONFIG_PACK: pack });
  assert.deepEqual([c.sid, c.wallet, c.keyIndex, c.mode], ['123', '456', '2', 'live']);
  assert.ok(!c.privateKey.includes('\r'));
});

test('purchase request is signed over the values in posted order, with no personal data', () => {
  const fields = buildPurchase({ ...cfg, privateKey: myposPriv }, {
    orderId: 'TAR-X-1', amount: 20, currency: 'EUR', item: 'Deposit', note: 'n',
    urls: { ok: 'https://x/ok', cancel: 'https://x/c', notify: 'https://x/n' },
  });
  const [name, sig] = fields.at(-1);
  assert.equal(name, 'Signature');
  assert.ok(verify(fields.slice(0, -1).map(f => f[1]), sig, myposPub));
  const d = Object.fromEntries(fields);
  assert.equal(d.Amount, '20.00');
  assert.equal(d.PaymentParametersRequired, '2');
  assert.ok(!Object.keys(d).some(k => k.startsWith('Customer')));
});

test('bookable days: open days only, tomorrow onwards, holidays excluded', () => {
  const days = bookableDays(new Date('2026-12-20T10:00:00Z'));
  assert.equal(days[0], '2026-12-21');
  assert.ok(!days.includes('2026-12-25') && !days.includes('2026-12-26'), 'Christmas closed');
  assert.ok(!days.includes('2026-12-27'), 'Sunday closed');
  assert.ok(days.every(isOpen));
  assert.equal(todayInIreland(new Date('2026-06-30T23:30:00Z')), '2026-07-01', 'Irish summer time');
});

test('order references carry service and day', () => {
  assert.deepEqual(parseOrderId('TAR-MINI-VALET-20261212-AB12CD34').day, '2026-12-12');
  assert.equal(parseOrderId('TAR-MINI-VALET-20261212-AB12CD34').service.id, 'mini-valet');
  assert.equal(parseOrderId('TAR-NOPE-20261212-AB12'), null);
  assert.equal(parseOrderId('junk'), null);
});

test('checkout: price from the catalogue, day must be bookable', async () => {
  const store = await bookingStore();
  const order = await validate({ service: 'full-valet', day, amount: '0.01' }, store);
  assert.equal(order.amount, SERVICES.find(s => s.id === 'full-valet').payNow);
  assert.match(order.orderId, new RegExp(`^TAR-FULL-VALET-${ymd}-`));
  assert.ok((await validate({ service: 'nope', day }, store)).error);
  assert.ok((await validate({ service: 'tyres', day: '2020-01-01' }, store)).error);
});

test('checkout endpoint returns a signed myPOS form', async () => {
  const res = await checkout(new Request('https://tar.example/api/checkout', {
    method: 'POST',
    body: JSON.stringify({ service: 'remap', day }),
  }));
  assert.equal(res.status, 200);
  const d = Object.fromEntries((await res.json()).fields);
  assert.equal(d.Amount, money(SERVICES.find(s => s.id === 'remap').payNow));
  assert.equal(d.URL_Notify, 'https://tar.example/api/mypos/notify');
  assert.equal((await checkout(new Request('https://tar.example/api/checkout'))).status, 405);
});

test('genuine payment notification is accepted', () => {
  const r = checkNotification(paid(`TAR-FULL-VALET-${ymd}-ABC1`, money(240)), cfg);
  assert.equal(r.ok, true);
  assert.equal(r.order.day, day);
});

test('forged, tampered or under-paid notifications are rejected', () => {
  const forged = paid(`TAR-FULL-VALET-${ymd}-ABC1`, '240.00');
  forged[2] = ['Amount', '2.40'];
  assert.equal(checkNotification(forged, cfg).reason, 'bad signature');
  assert.equal(checkNotification(paid(`TAR-FULL-VALET-${ymd}-ABC1`, '2.40'), cfg).reason, 'amount mismatch');
  assert.equal(checkNotification(paid('NOT-OURS', '1.00'), cfg).reason, 'unknown order');
  const otherStore = notification({ IPCmethod: 'IPCPurchaseNotify', SID: '999', Amount: '240.00', Currency: 'EUR', OrderID: `TAR-FULL-VALET-${ymd}-A` });
  assert.equal(checkNotification(otherStore, cfg).reason, 'wrong store');
  assert.equal(verifyCallback([['Amount', '1']], myposPub), false);
});

test('paid bookings fill the day, retries are not double-counted, overflow is refused', async () => {
  const store = await bookingStore();
  const target = bookableDays().at(-1);
  const t = target.replace(/-/g, '');
  const cap = CAPACITY.valet;
  for (let i = 0; i < cap; i++) {
    const r = checkNotification(paid(`TAR-MINI-VALET-${t}-N${i}`, money(80)), cfg);
    assert.equal(await recordBooking(store, r.order, r.data, 'test'), 'saved');
  }
  const again = checkNotification(paid(`TAR-MINI-VALET-${t}-N0`, money(80)), cfg);
  assert.equal(await recordBooking(store, again.order, again.data, 'test'), 'duplicate');
  assert.equal((await bookedCounts(store, 'valet'))[target], cap);

  const late = checkNotification(paid(`TAR-FULL-VALET-${t}-LATE`, money(240)), cfg);
  assert.equal(await recordBooking(store, late.order, late.data, 'test'), 'full');

  const res = await availability(new Request('https://tar.example/api/availability?service=full-valet'));
  const days = (await res.json()).days;
  assert.equal(days.find(d => d.date === target).full, true);
  assert.equal(days.find(d => d.date === day).full, false);
  // Workshop jobs use a separate capacity.
  const ws = await (await availability(new Request('https://tar.example/api/availability?service=tyres'))).json();
  assert.equal(ws.days.find(d => d.date === target).full, false);

  assert.ok((await validate({ service: 'full-valet', day: target }, store)).error.includes('booked up'));
  assert.equal((await upcomingBookings(store, todayInIreland())).length, cap);
});

test('notify endpoint rejects anything not signed by myPOS', async () => {
  // With no env configured the function uses the real sandbox certificate, so our test key is "forged".
  const body = new URLSearchParams(paid(`TAR-FULL-VALET-${ymd}-ABC1`, '240.00')).toString();
  const res = await notify(new Request('https://tar.example/api/mypos/notify', { method: 'POST', body }));
  assert.equal(res.status, 400);
  assert.notEqual(await res.text(), 'OK');
});

test('return URLs send the customer to the right page', async () => {
  const ok = await ret(new Request('https://tar.example/api/mypos/return/ok', { method: 'POST', body: 'IPCmethod=IPCPurchaseOK&OrderID=TAR-REMAP-20261212-AB12<script>' }), { params: { status: 'ok' } });
  assert.equal(ok.status, 303);
  const loc = new URL(ok.headers.get('location'), 'https://x');
  assert.equal(loc.pathname, '/payment/success/');
  assert.equal(loc.searchParams.get('ref'), 'TAR-REMAP-20261212-AB12script', 'markup stripped');
  assert.equal(loc.searchParams.get('service'), null, 'tampered ref is not treated as a booking');
  const good = await ret(new Request('https://tar.example/api/mypos/return/ok?OrderID=TAR-REMAP-20261212-AB12'), { params: { status: 'ok' } });
  const g = new URL(good.headers.get('location'), 'https://x').searchParams;
  assert.deepEqual([g.get('service'), g.get('day')], ['ECU remapping', 'Sat 12 Dec']);
  const cancel = await ret(new Request('https://tar.example/api/mypos/return/cancel?OrderID=TAR-X-1'), { params: { status: 'cancel' } });
  assert.equal(cancel.headers.get('location'), '/payment/cancelled/?ref=TAR-X-1');
});
