import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { loadConfig, sign, verify, verifyCallback, buildPurchase } from '../lib/mypos.mjs';
import { SERVICES } from '../lib/catalogue.mjs';
import checkout, { validate } from '../netlify/functions/checkout.mjs';
import notify, { checkNotification, expectedAmount } from '../netlify/functions/mypos-notify.mjs';
import ret from '../netlify/functions/mypos-return.mjs';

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

test('purchase request is signed over the values in posted order', () => {
  const fields = buildPurchase({ ...cfg, privateKey: myposPriv }, {
    orderId: 'TAR-X-1', amount: 20, currency: 'EUR', item: 'Deposit', note: 'n',
    customer: { name: 'Seán Ó Briain', email: 'a@b.ie', phone: '' },
    urls: { ok: 'https://x/ok', cancel: 'https://x/c', notify: 'https://x/n' },
  });
  const [name, sig] = fields.at(-1);
  assert.equal(name, 'Signature');
  assert.ok(verify(fields.slice(0, -1).map(f => f[1]), sig, myposPub));
  const d = Object.fromEntries(fields);
  assert.equal(d.Amount, '20.00');
  assert.equal(d.CustomerFirstNames, 'Seán');
  assert.equal(d.CustomerFamilyName, 'Ó Briain');
  assert.ok(!('CustomerPhone' in d), 'empty phone is left out');
});

test('booking price always comes from the catalogue, never the browser', () => {
  const order = validate({ type: 'booking', service: 'full-valet', amount: '0.01', name: 'Jo Bloggs', email: 'jo@x.ie', phone: '0871234567' });
  assert.equal(order.amount, SERVICES.find(s => s.id === 'full-valet').payNow);
});

test('booking validation', () => {
  assert.deepEqual(validate({ type: 'booking', service: 'nope', name: 'J', email: 'x', phone: '1' }).errors, ['name', 'email', 'phone', 'service']);
  assert.deepEqual(validate({ type: 'booking', service: 'other', name: 'Jo', email: 'jo@x.ie', phone: '0871234567' }).errors, ['service-no-payment']);
});

test('bill payment validation (phone optional, amount limits)', () => {
  const ok = validate({ type: 'invoice', invoice: 'inv-1042', amount: '245,5', name: 'Jo Bloggs', email: 'jo@x.ie' });
  assert.equal(ok.amount, 245.5);
  assert.match(ok.orderId, /^TAR-INV-INV1042-/);
  assert.deepEqual(validate({ type: 'invoice', invoice: '', amount: '0.5', name: 'Jo', email: 'jo@x.ie' }).errors, ['invoice', 'amount']);
  assert.deepEqual(validate({ type: 'invoice', invoice: '1', amount: '99999', name: 'Jo', email: 'jo@x.ie' }).errors, ['amount']);
});

test('checkout endpoint returns a signed myPOS form', async () => {
  const res = await checkout(new Request('https://tar.example/api/checkout', {
    method: 'POST',
    body: JSON.stringify({ type: 'booking', service: 'remap', name: 'Jo Bloggs', email: 'jo@x.ie', phone: '0871234567' }),
  }));
  assert.equal(res.status, 200);
  const data = await res.json();
  const d = Object.fromEntries(data.fields);
  assert.equal(d.Amount, '50.00');
  assert.equal(d.URL_Notify, 'https://tar.example/api/mypos/notify');
  assert.equal((await checkout(new Request('https://tar.example/api/checkout'))).status, 405);
});

test('order references map back to the expected amount', () => {
  assert.equal(expectedAmount('TAR-MINI-VALET-ABC123'), '40.00');
  assert.equal(expectedAmount('TAR-INV-1042-ABC123'), null);
  assert.equal(expectedAmount('SOMETHING-ELSE'), undefined);
});

test('genuine payment notification is accepted', () => {
  assert.equal(checkNotification(paid('TAR-FULL-VALET-ABC1', '120.00'), cfg).ok, true);
  assert.equal(checkNotification(paid('TAR-INV-1042-ABC1', '245.50'), cfg).ok, true);
});

test('forged, tampered or under-paid notifications are rejected', () => {
  const forged = paid('TAR-FULL-VALET-ABC1', '120.00');
  forged[2] = ['Amount', '1.20'];
  assert.equal(checkNotification(forged, cfg).reason, 'bad signature');
  assert.equal(checkNotification(paid('TAR-FULL-VALET-ABC1', '1.20'), cfg).reason, 'amount mismatch');
  assert.equal(checkNotification(paid('NOT-OURS', '1.00'), cfg).reason, 'unknown order');
  const otherStore = notification({ IPCmethod: 'IPCPurchaseNotify', SID: '999', Amount: '120.00', Currency: 'EUR', OrderID: 'TAR-FULL-VALET-A' });
  assert.equal(checkNotification(otherStore, cfg).reason, 'wrong store');
  assert.equal(verifyCallback([['Amount', '1']], myposPub), false);
});

test('notify endpoint answers exactly "OK" or rejects', async () => {
  // With no env configured the function uses the real sandbox certificate, so our test key is "forged".
  const body = new URLSearchParams(paid('TAR-FULL-VALET-ABC1', '120.00')).toString();
  const res = await notify(new Request('https://tar.example/api/mypos/notify', { method: 'POST', body }));
  assert.equal(res.status, 400);
  assert.notEqual(await res.text(), 'OK');
});

test('return URLs send the customer to the right page', async () => {
  const ok = await ret(new Request('https://tar.example/api/mypos/return/ok', { method: 'POST', body: 'IPCmethod=IPCPurchaseOK&OrderID=TAR-REMAP-ABC<script>' }), { params: { status: 'ok' } });
  assert.equal(ok.status, 303);
  assert.equal(ok.headers.get('location'), '/payment/success/?ref=TAR-REMAP-ABCscript');
  const cancel = await ret(new Request('https://tar.example/api/mypos/return/cancel?OrderID=TAR-X-1'), { params: { status: 'cancel' } });
  assert.equal(cancel.headers.get('location'), '/payment/cancelled/?ref=TAR-X-1');
});
