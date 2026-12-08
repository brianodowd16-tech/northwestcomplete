// npm test — checks myPOS signing and the full checkout -> notify -> redirect flow
// with throwaway keys standing in for the shop's and myPOS's.

import assert from 'node:assert/strict';
import { createSign, createVerify, generateKeyPairSync } from 'node:crypto';
import { mkdtemp } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

const pemPair = () => generateKeyPairSync('rsa', { modulusLength: 2048, publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' } });
const shop = pemPair();
const mypos = pemPair();

// myPOS's documented recipe, written independently of server/mypos.mjs.
const recipe = (values) => Buffer.from(values.join('-')).toString('base64');

test('IPCPurchase form: field order, amounts, signature last and valid', async () => {
  const { purchaseForm } = await import('./mypos.mjs');
  const form = purchaseForm({
    config: { sid: '000000000000010', walletNumber: '61938166610', keyIndex: 1, privateKey: shop.privateKey, currency: 'EUR', test: true },
    orderId: 'SM-TEST-1',
    lines: [{ name: 'Incense Sticks', qty: 2, price: 3.9 }, { name: 'Dreamcatcher', qty: 1, price: 18 }],
    customer: { firstName: 'Ana', lastName: 'Borg', email: 'ana@example.com' },
    urls: { ok: 'https://x/ok', cancel: 'https://x/cancel', notify: 'https://x/notify' },
  });
  const names = form.fields.map(([k]) => k);
  assert.equal(form.action, 'https://www.mypos.com/vmp/checkout-test');
  assert.deepEqual(names.slice(0, 3), ['IPCmethod', 'IPCVersion', 'IPCLanguage']);
  assert.equal(names.at(-1), 'Signature');
  const get = (k) => form.fields.find(([n]) => n === k)[1];
  assert.equal(get('Amount'), '25.80');
  assert.equal(get('CartItems'), '2');
  assert.equal(get('Price_1'), '3.90');
  assert.equal(get('Amount_1'), '7.80');
  const v = createVerify('RSA-SHA256');
  v.update(recipe(form.fields.slice(0, -1).map(([, val]) => val)));
  assert.ok(v.verify(shop.publicKey, get('Signature'), 'base64'), 'signature verifies with the shop public key');
});

test('checkout -> myPOS notify -> back to tour', async (t) => {
  Object.assign(process.env, {
    PORT: '0', DATA_DIR: await mkdtemp(path.join(os.tmpdir(), 'orders-')),
    MYPOS_SID: '000000000000010', MYPOS_WALLET: '61938166610', MYPOS_KEY_INDEX: '1',
    MYPOS_PRIVATE_KEY: shop.privateKey, MYPOS_PUBLIC_CERT: mypos.publicKey, MYPOS_TEST: '1', ALLOW_PLACEHOLDERS: '1',
  });
  const { server } = await import('./app.mjs');
  await new Promise((r) => server.listen(0, r));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;

  // Browser-sent prices are ignored: the server prices from products.json.
  const res = await fetch(`${base}/api/checkout`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ tour: 'stonemarket', lines: [{ sku: 'sm-i1', qty: 2, price: 0.01 }], fulfilment: 'collect', customer: { firstName: 'Ana', lastName: 'Borg', email: 'ana@example.com' } }),
  });
  assert.equal(res.status, 200, await res.clone().text());
  const { orderId, fields } = await res.json();
  assert.equal(fields.find(([k]) => k === 'Amount')[1], '7.80');

  const notifyBody = (amount) => {
    const f = [['IPCmethod', 'IPCPurchaseNotify'], ['Amount', amount], ['Currency', 'EUR'], ['OrderID', orderId], ['IPC_Trnref', '12345'], ['RequestDateTime', '2026-11-19 12:00:00'], ['RequestSTAN', '000001'], ['PAN', '4242'], ['PaymentType', '1']];
    const s = createSign('RSA-SHA256');
    s.update(recipe(f.map(([, v]) => v)));
    f.push(['Signature', s.sign(mypos.privateKey, 'base64')]);
    return new URLSearchParams(f).toString();
  };
  const post = (body) => fetch(`${base}/api/mypos/notify`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body });

  const forged = notifyBody('7.80').replace('Amount=7.80', 'Amount=0.01');
  assert.equal((await post(forged)).status, 400, 'tampered notify is rejected');
  assert.equal((await post(notifyBody('1.00'))).status, 400, 'wrong amount is rejected');

  const ok = await post(notifyBody('7.80'));
  assert.equal(ok.status, 200);
  assert.equal(await ok.text(), 'OK');
  assert.equal((await post(notifyBody('7.80'))).status, 200, 'repeat notify is fine');

  const status = await (await fetch(`${base}/api/orders/${orderId}`)).json();
  assert.equal(status.status, 'paid');

  const back = await fetch(`${base}/api/mypos/ok`, { method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: `OrderID=${orderId}` });
  assert.equal(back.status, 303);
  assert.equal(back.headers.get('location'), `/?tour=stonemarket&order=${orderId}&payment=ok`);

  const bad = await fetch(`${base}/api/checkout`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ tour: 'stonemarket', lines: [{ sku: 'nope', qty: 1 }], customer: {} }) });
  assert.equal(bad.status, 400);
  const escape = await fetch(`${base}/..%2f..%2fpackage.json`);
  assert.equal(escape.status, 403, 'no files outside dist/');
  assert.ok(!(await escape.text()).includes('"scripts"'));
});

test('shopping assistant: offline without a key, validates input with one', async () => {
  const { server } = await import('./app.mjs');
  await new Promise((r) => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = (body) => fetch(`${base}/api/consult`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const saved = process.env.ANTHROPIC_API_KEY;
  try {
    delete process.env.ANTHROPIC_API_KEY;
    assert.equal((await post({ tour: 'stonemarket', messages: [{ role: 'user', content: 'hi' }] })).status, 503);
    process.env.ANTHROPIC_API_KEY = 'test-key-not-used';
    assert.equal((await post({ tour: 'nope', messages: [{ role: 'user', content: 'hi' }] })).status, 400);
    assert.equal((await post({ tour: 'stonemarket', messages: [{ role: 'user', content: 'x'.repeat(900) }] })).status, 400);
    assert.equal((await post({ tour: 'stonemarket', messages: [{ role: 'user', content: 'hi' }, { role: 'assistant', content: 'hello' }] })).status, 400);
  } finally {
    if (saved === undefined) delete process.env.ANTHROPIC_API_KEY;
    else process.env.ANTHROPIC_API_KEY = saved;
    server.close();
  }
});
