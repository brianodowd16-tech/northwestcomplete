import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { loadConfig, sign, verify, verifyCallback, buildPurchase, buildTokenCharge, verifyJsonResponse, chargeToken, money } from '../lib/mypos.mjs';
import { SERVICES, PLANS, CAPACITY, planPrice, findPlan, REFERRER_REWARD } from '../lib/catalogue.mjs';
import { bookableDays, getStore, bookedCounts, parseOrderId, isOpen, today, upcomingBookings } from '../lib/schedule.mjs';
import { newMemberId, newMember, getMember, saveMember, memberToken, memberIdFromToken, inviteToken, inviterIdFromToken, validInviter, renewDue, addMonths, useCredit } from '../lib/members.mjs';
import checkout, { validate } from '../netlify/functions/checkout.mjs';
import notify, { checkNotification, recordBooking, recordMembership } from '../netlify/functions/mypos-notify.mjs';
import availability from '../netlify/functions/availability.mjs';
import member from '../netlify/functions/member.mjs';
import invite from '../netlify/functions/invite.mjs';
import ret from '../netlify/functions/mypos-return.mjs';

const day = bookableDays()[0];
const ymd = day.replace(/-/g, '');
const plan = id => findPlan(id);

// A stand-in "myPOS" key pair, so the tests can sign notifications like myPOS does.
const mypos = crypto.generateKeyPairSync('rsa', { modulusLength: 1024 });
const myposPub = mypos.publicKey.export({ type: 'spki', format: 'pem' });
const myposPriv = mypos.privateKey.export({ type: 'pkcs1', format: 'pem' });
const cfg = { ...loadConfig({}), publicCert: myposPub, privateKey: myposPriv };

function notification(fields) {
  const pairs = Object.entries(fields);
  return [...pairs, ['Signature', sign(pairs.map(p => p[1]), myposPriv)]];
}
const paid = (orderId, amount, extra = {}) => notification({
  IPCmethod: 'IPCPurchaseNotify', SID: cfg.sid, Amount: amount, Currency: 'EUR', OrderID: orderId,
  IPC_Trnref: '813705', RequestSTAN: '000006', RequestDateTime: '2026-12-08 10:39:37',
  CustomerEmail: 'ceo@example.com', CustomerPhone: '+35699000000', CustomerFirstNames: 'Ann', CustomerFamilyName: 'Borg',
  ...extra,
});

// A private store for tests that scan every member.
function memStore() {
  const map = new Map();
  return {
    async get(k) { return map.has(k) ? structuredClone(map.get(k)) : null; },
    async setJSON(k, v) { map.set(k, structuredClone(v)); },
    async list({ prefix }) { return { blobs: [...map.keys()].filter(k => k.startsWith(prefix)).map(key => ({ key })) }; },
  };
}
const subId = (planId, id, opts, inviter = 'X') => `CP-SUB-${planId.toUpperCase()}-${id}-${opts}-${inviter}-AB12CD34`;

// ---------- myPOS ----------
test('sign/verify round trip, and tampering breaks it', () => {
  const values = ['IPCPurchase', '1.4', 'Żebbuġ', '20.00'];
  const sig = sign(values, myposPriv);
  assert.ok(verify(values, sig, myposPub));
  assert.ok(!verify(['IPCPurchase', '1.4', 'Żebbuġ', '2.00'], sig, myposPub));
  assert.ok(!verify(values, 'garbage', myposPub));
});

test('defaults to the myPOS sandbox; live mode needs real credentials', () => {
  const c = loadConfig({});
  assert.deepEqual([c.mode, c.url, c.sid], ['test', 'https://www.mypos.com/vmp/checkout-test', '000000000000010']);
  assert.throws(() => loadConfig({ MYPOS_MODE: 'live' }), /live mode needs/);
  const pack = Buffer.from(JSON.stringify({ sid: '000000000000010', cn: '1', pk: 'k', pc: 'c', idx: 1 })).toString('base64');
  assert.throws(() => loadConfig({ MYPOS_MODE: 'live', MYPOS_CONFIG_PACK: pack }), /sandbox credentials/);
});

test('purchase: signed in posted order, no personal data, card stored only for memberships', () => {
  const urls = { ok: 'https://x/ok', cancel: 'https://x/c', notify: 'https://x/n' };
  const one = buildPurchase(cfg, { orderId: 'CP-X-1', amount: 300, currency: 'EUR', item: 'Diagnostics', note: 'n', urls });
  const [name, sig] = one.at(-1);
  assert.equal(name, 'Signature');
  assert.ok(verify(one.slice(0, -1).map(f => f[1]), sig, myposPub));
  const d = Object.fromEntries(one);
  assert.deepEqual([d.Amount, d.PaymentParametersRequired, d.CardTokenRequest], ['300.00', '2', '0']);
  assert.ok(!Object.keys(d).some(k => k.startsWith('Customer')));
  const sub = Object.fromEntries(buildPurchase(cfg, { orderId: 'CP-X-2', amount: 690, currency: 'EUR', item: 'M', note: 'n', urls, storeCard: true }));
  assert.equal(sub.CardTokenRequest, '2');
});

test('token charge is signed; response signature is checked', async () => {
  const fields = buildTokenCharge(cfg, { orderId: 'CP-REN-1', amount: 690, currency: 'EUR', cardToken: 'TOK', item: 'Concierge', note: 'n' });
  const d = Object.fromEntries(fields);
  assert.deepEqual([d.IPCmethod, d.CardToken, d.Amount, d.OutputFormat], ['IPCIAPurchase', 'TOK', '690.00', 'JSON']);
  assert.ok(verify(fields.slice(0, -1).map(f => f[1]), d.Signature, myposPub));

  const reply = body => async () => new Response(JSON.stringify(body));
  const signed = o => ({ ...o, Signature: sign(Object.values(o).map(String), myposPriv) });
  const ok = await chargeToken(cfg, { orderId: 'A', amount: 1, currency: 'EUR', cardToken: 'T', item: 'i', note: 'n' }, reply(signed({ IPCmethod: 'IPCIAPurchase', Status: 0, IPC_Trnref: '99' })));
  assert.deepEqual([ok.ok, ok.trnref], [true, '99']);
  const declined = await chargeToken(cfg, { orderId: 'A', amount: 1, currency: 'EUR', cardToken: 'T', item: 'i', note: 'n' }, reply(signed({ IPCmethod: 'IPCIAPurchase', Status: 3, StatusMsg: 'Declined' })));
  assert.deepEqual([declined.ok, declined.message], [false, 'Declined']);
  const forged = await chargeToken(cfg, { orderId: 'A', amount: 1, currency: 'EUR', cardToken: 'T', item: 'i', note: 'n' }, reply({ IPCmethod: 'IPCIAPurchase', Status: 0, Signature: 'x' }));
  assert.deepEqual([forged.ok, forged.status], [false, 'bad-signature']);
  assert.equal(verifyJsonResponse({ a: 1 }, myposPub), false);
});

// ---------- Pricing ----------
test('plan pricing: extra cars, annual, friend offer', () => {
  const c = plan('concierge');
  assert.deepEqual(planPrice(c), { monthly: 690, charge: 690, recurring: 690, interval: 'month', includes: { 'full-valet': 1, 'mini-valet': 1 }, discount: 0 });
  const two = planPrice(c, { cars: 2 });
  assert.equal(two.monthly, 1100);                     // 690 × 1.6, rounded to €10
  assert.deepEqual(two.includes, { 'full-valet': 2, 'mini-valet': 2 });
  const year = planPrice(c, { cars: 2, billing: 'year' });
  assert.deepEqual([year.recurring, year.charge, year.interval], [11000, 11000, 'year']);
  const friend = planPrice(c, { invited: true });
  assert.deepEqual([friend.charge, friend.recurring], [340, 690], 'half the first month, full price after');
  for (const p of PLANS) for (const cars of [1, 2, 3, 4]) assert.equal(planPrice(p, { cars }).monthly % 10, 0);
});

test('single visits are three times the TAR prices', () => {
  const tar = { mechanical: 40, diagnostics: 100, tyres: 40, remap: 100, 'mini-valet': 80, 'full-valet': 240, correction: 100 };
  for (const [id, p] of Object.entries(tar)) assert.equal(SERVICES.find(s => s.id === id).payNow, p * 3, id);
});

// ---------- Days & references ----------
test('bookable days: open days only, tomorrow onwards, Malta holidays excluded', () => {
  const days = bookableDays(new Date('2026-12-20T10:00:00Z'));
  assert.equal(days[0], '2026-12-21');
  assert.ok(!days.includes('2026-12-25') && !days.includes('2026-12-27'));
  assert.ok(days.every(isOpen));
  assert.equal(today(new Date('2026-06-30T22:30:00Z')), '2026-07-01', 'Malta summer time');
});

test('order references carry service/day or plan/options', () => {
  assert.deepEqual(parseOrderId('CP-MINI-VALET-20261212-AB12CD34').day, '2026-12-12');
  const s = parseOrderId(subId('complete', 'ABCDEF123456', '3Y', '0123456789AB'));
  assert.deepEqual([s.type, s.plan.id, s.memberId, s.options, s.inviter],
    ['membership', 'complete', 'ABCDEF123456', { cars: 3, billing: 'year', invited: true }, '0123456789AB']);
  assert.equal(parseOrderId(subId('complete', 'ABCDEF123456', '5M')), null, 'over the car limit');
  assert.equal(parseOrderId(subId('gold', 'ABCDEF123456', '1M')), null);
  assert.equal(parseOrderId('junk'), null);
});

// ---------- Checkout ----------
test('checkout: prices from the catalogue, never from the browser', async () => {
  const store = await getStore();
  const b = await validate({ service: 'full-valet', day, amount: '0.01' }, store);
  assert.equal(b.amount, 720);
  assert.match(b.orderId, new RegExp(`^CP-FULL-VALET-${ymd}-`));
  assert.ok((await validate({ service: 'nope', day }, store)).error);
  assert.ok((await validate({ service: 'tyres', day: '2020-01-01' }, store)).error);

  const m = await validate({ plan: 'signature', cars: 2, billing: 'year', amount: 1 }, store);
  assert.equal(m.amount, planPrice(plan('signature'), { cars: 2, billing: 'year' }).charge);
  assert.equal(m.storeCard, true);
  assert.equal(parseOrderId(m.orderId).options.cars, 2);
  assert.ok((await validate({ plan: 'signature', cars: 9 }, store)).error);
  assert.ok((await validate({ plan: 'platinum' }, store)).error);
  const fake = await validate({ plan: 'signature', invite: 'ABCDEF123456.forged' }, store);
  assert.equal(parseOrderId(fake.orderId).inviter, null, 'forged invite ignored');
});

test('checkout endpoint returns a signed myPOS form', async () => {
  const res = await checkout(new Request('https://cp.example/api/checkout', { method: 'POST', body: JSON.stringify({ plan: 'concierge' }) }));
  assert.equal(res.status, 200);
  const d = Object.fromEntries((await res.json()).fields);
  assert.deepEqual([d.Amount, d.CardTokenRequest], ['690.00', '2']);
  assert.equal(d.URL_Notify, 'https://cp.example/api/mypos/notify');
  assert.equal((await checkout(new Request('https://cp.example/api/checkout'))).status, 405);
});

// ---------- Notifications ----------
test('notifications: forged, under-paid and card-less memberships are rejected', () => {
  assert.equal(checkNotification(paid(`CP-FULL-VALET-${ymd}-ABC1`, '720.00'), cfg).ok, true);
  const forged = paid(`CP-FULL-VALET-${ymd}-ABC1`, '720.00');
  forged[2] = ['Amount', '7.20'];
  assert.equal(checkNotification(forged, cfg).reason, 'bad signature');
  assert.equal(checkNotification(paid(`CP-FULL-VALET-${ymd}-ABC1`, '7.20'), cfg).reason, 'amount mismatch');
  assert.equal(checkNotification(paid('NOT-OURS', '1.00'), cfg).reason, 'unknown order');

  const id = subId('concierge', 'ABCDEF000001', '2M');
  assert.equal(checkNotification(paid(id, '1100.00', { CardToken: 'T' }), cfg).ok, true);
  assert.equal(checkNotification(paid(id, '690.00', { CardToken: 'T' }), cfg).reason, 'amount mismatch', 'paid for 1 car, claims 2');
  assert.equal(checkNotification(paid(id, '1100.00'), cfg).reason, 'card not stored');
  const friend = subId('concierge', 'ABCDEF000001', '1M', '0123456789AB');
  assert.equal(checkNotification(paid(friend, '340.00', { CardToken: 'T' }), cfg).ok, true);
  assert.equal(checkNotification(paid('CP-REN-ABCDEF000001-202701-X1', '690.00'), cfg).ignored, true);
  assert.equal(verifyCallback([['Amount', '1']], myposPub), false);
});

test('paid bookings fill the day, retries are not double-counted, overflow is refused', async () => {
  const store = await getStore();
  const target = bookableDays().at(-1);
  const t = target.replace(/-/g, '');
  for (let i = 0; i < CAPACITY.valet; i++) {
    const r = checkNotification(paid(`CP-MINI-VALET-${t}-N${i}`, '240.00'), cfg);
    assert.equal(await recordBooking(store, r.order, r.data, 'test'), 'saved');
  }
  const again = checkNotification(paid(`CP-MINI-VALET-${t}-N0`, '240.00'), cfg);
  assert.equal(await recordBooking(store, again.order, again.data, 'test'), 'duplicate');
  assert.equal((await bookedCounts(store, 'valet'))[target], CAPACITY.valet);
  const late = checkNotification(paid(`CP-FULL-VALET-${t}-LATE`, '720.00'), cfg);
  assert.equal(await recordBooking(store, late.order, late.data, 'test'), 'full');

  const days = (await (await availability(new Request('https://cp.example/api/availability?service=full-valet'))).json()).days;
  assert.equal(days.find(d => d.date === target).full, true);
  const ws = await (await availability(new Request('https://cp.example/api/availability?service=tyres'))).json();
  assert.equal(ws.days.find(d => d.date === target).full, false, 'workshop has its own capacity');
  const saved = (await upcomingBookings(store, today())).find(b => b.id === `CP-MINI-VALET-${t}-N0`);
  assert.deepEqual(saved.customer, { name: 'Ann Borg', email: 'ceo@example.com', phone: '+35699000000' });
});

test('notify endpoint rejects anything not signed by myPOS', async () => {
  const body = new URLSearchParams(paid(`CP-FULL-VALET-${ymd}-ABC1`, '720.00')).toString();
  const res = await notify(new Request('https://cp.example/api/mypos/notify', { method: 'POST', body }));
  assert.equal(res.status, 400);
});

// ---------- Members ----------
test('signed links: member and invite tokens cannot be forged or swapped', () => {
  const id = newMemberId();
  assert.match(id, /^[A-F0-9]{12}$/);
  assert.equal(memberIdFromToken(memberToken(id)), id);
  assert.equal(inviterIdFromToken(inviteToken(id)), id);
  assert.equal(memberIdFromToken(inviteToken(id)), null, 'an invite link is not a member link');
  assert.equal(memberIdFromToken(`${id}.AAAAAAAAAAAAAAAAAAAAAA`), null);
  assert.equal(memberIdFromToken('junk'), null);
  assert.equal(addMonths('2027-01-31T06:00:00.000Z', 1), '2027-02-28T06:00:00.000Z');
});

test('a friend joins: membership starts, inviter gets a full valet', async () => {
  const store = await getStore();
  const inviterId = newMemberId();
  const r1 = checkNotification(paid(subId('signature', inviterId, '1M'), '390.00', { CardToken: 'TOK1', PAN: '4242' }), cfg);
  assert.equal(await recordMembership(store, r1.order, r1.data, 'test'), 'saved');
  assert.equal(await recordMembership(store, r1.order, r1.data, 'test'), 'duplicate');
  const inviter = await getMember(store, inviterId);
  assert.deepEqual([inviter.status, inviter.cardLast4, inviter.credits], ['active', '4242', { 'mini-valet': 2 }]);
  assert.equal(await validInviter(store, inviteToken(inviterId)), inviterId);

  const friendId = newMemberId();
  const r2 = checkNotification(paid(subId('complete', friendId, '1M', inviterId), '590.00', { CardToken: 'TOK2' }), cfg);
  assert.equal(r2.ok, true);
  await recordMembership(store, r2.order, r2.data, 'test');
  const friend = await getMember(store, friendId);
  assert.deepEqual([friend.invitedBy, friend.recurring, friend.payments[0].amount], [inviterId, 1190, 590]);
  const after = await getMember(store, inviterId);
  assert.equal(after.credits['full-valet'], REFERRER_REWARD['full-valet']);
  assert.equal(after.referrals, 1);

  const res = await invite(new Request(`https://cp.example/api/invite?invite=${inviteToken(inviterId)}`));
  assert.deepEqual(await res.json(), { valid: true });
});

test('member page: view, book with a credit, run out, cancel', async () => {
  const store = await getStore();
  const id = newMemberId();
  const r = checkNotification(paid(subId('signature', id, '1M'), '390.00', { CardToken: 'T' }), cfg);
  await recordMembership(store, r.order, r.data, 'test');
  const m = memberToken(id);
  const call = (action, body) => member(
    new Request(`https://cp.example/api/member${action ? `/${action}` : `?m=${m}`}`, body ? { method: 'POST', body: JSON.stringify({ m, ...body }) } : {}),
    { params: { action } });

  const v = await (await call()).json();
  assert.deepEqual([v.plan.name, v.status, v.credits[0].left, v.credits[0].of], ['Signature', 'active', 2, 2]);
  assert.ok(v.days['mini-valet'].length > 0);
  assert.match(v.invite, /\/\?invite=/);

  const d = bookableDays()[1];
  assert.equal((await call('book', { service: 'mini-valet', day: d })).status, 200);
  const v2 = await (await call('book', { service: 'mini-valet', day: d })).json();
  assert.equal(v2.credits[0].left, 0);
  assert.equal(v2.bookings.length, 2);
  const none = await call('book', { service: 'mini-valet', day: d });
  assert.equal(none.status, 422);
  assert.match((await none.json()).error, /No mini valet left/);
  assert.equal((await call('book', { service: 'full-valet', day: d })).status, 422, 'not in the plan');

  const c = await (await call('cancel', {})).json();
  assert.equal(c.status, 'cancelled');
  assert.equal((await member(new Request('https://cp.example/api/member?m=ABCDEF123456.nope'), { params: {} })).status, 404);
});

// ---------- Renewals ----------
test('renewals: charge, reset credits, retry, pause, end, monthly reset for annual', async () => {
  const store = memStore();
  const start = new Date('2027-01-15T07:00:00Z');
  const make = async (planId, options, patch = {}) => {
    const m = { ...newMember({ id: newMemberId(), plan: plan(planId), options, cardToken: 'T', pan: '1', customer: {}, trnref: '', now: start }), ...patch };
    await saveMember(store, m);
    return m.id;
  };
  const good = await make('concierge', { cars: 2, billing: 'month' });
  const bad = await make('signature', { cars: 1, billing: 'month' });
  const leaving = await make('signature', { cars: 1, billing: 'month' }, { status: 'cancelled' });
  const annual = await make('complete', { cars: 1, billing: 'year' });

  const charges = [];
  const charge = async (_cfg, c) => { charges.push(c); return c.cardToken === 'DECLINE' ? { ok: false, status: '3', message: 'Declined' } : { ok: true, trnref: 'R' }; };
  const g0 = await getMember(store, good); g0.credits = { 'full-valet': 0, 'mini-valet': 0 }; await saveMember(store, g0);
  const b0 = await getMember(store, bad); b0.cardToken = 'DECLINE'; await saveMember(store, b0);

  const month = new Date('2027-02-15T08:00:00Z');
  const res = Object.fromEntries((await renewDue(store, cfg, { now: month, charge })).map(r => [r.id, r.result]));
  assert.deepEqual(res, { [good]: 'renewed', [bad]: 'failed', [leaving]: 'ended', [annual]: 'credits-reset' });
  assert.deepEqual(charges.map(c => money(c.amount)).sort(), ['1100.00', '390.00']);
  assert.ok(charges.every(c => c.orderId.startsWith('CP-REN-')));

  const g = await getMember(store, good);
  assert.deepEqual(g.credits, { 'full-valet': 2, 'mini-valet': 2 });
  assert.equal(g.nextChargeAt, '2027-03-15T07:00:00.000Z');
  assert.equal(g.payments.length, 2);
  const e = await getMember(store, leaving);
  assert.deepEqual([e.status, e.credits, e.cardToken], ['ended', {}, undefined]);
  const a = await getMember(store, annual);
  assert.equal(a.nextChargeAt, '2028-01-15T07:00:00.000Z', 'annual is not charged monthly');
  assert.equal(a.payments.length, 1);

  let b = await getMember(store, bad);
  assert.deepEqual([b.status, b.failedAttempts], ['past_due', 1]);
  for (let i = 0; i < 3; i++) await renewDue(store, cfg, { now: new Date(new Date(b.nextChargeAt).getTime() + 1000), charge }), (b = await getMember(store, bad));
  assert.equal(b.failedAttempts, 4);
  assert.equal(b.nextChargeAt.slice(0, 4), '9999', 'stops retrying');
  assert.equal(useCredit(b, 'mini-valet'), 'Membership not active.');
});

// ---------- Return ----------
test('return URLs send the customer to the right page', async () => {
  const ok = await ret(new Request('https://cp.example/api/mypos/return/ok?OrderID=CP-REMAP-20261212-AB12'), { params: { status: 'ok' } });
  const g = new URL(ok.headers.get('location'), 'https://x').searchParams;
  assert.deepEqual([g.get('service'), g.get('day')], ['ECU remapping', 'Sat 12 Dec']);
  const tampered = await ret(new Request('https://cp.example/api/mypos/return/ok', { method: 'POST', body: 'OrderID=CP-REMAP-20261212-AB12<script>' }), { params: { status: 'ok' } });
  assert.equal(new URL(tampered.headers.get('location'), 'https://x').searchParams.get('service'), null);
  const id = 'ABCDEF654321';
  const sub = await ret(new Request(`https://cp.example/api/mypos/return/ok?OrderID=${subId('signature', id, '1M')}`), { params: { status: 'ok' } });
  assert.equal(sub.headers.get('location'), `/member/?m=${memberToken(id)}&welcome=1`);
  const cancel = await ret(new Request('https://cp.example/api/mypos/return/cancel?OrderID=CP-X-1'), { params: { status: 'cancel' } });
  assert.equal(cancel.headers.get('location'), '/payment/cancelled/?ref=CP-X-1');
});
