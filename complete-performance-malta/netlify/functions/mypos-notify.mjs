// POST /api/mypos/notify
// Server-to-server payment confirmation from myPOS (IPCPurchaseNotify): the
// only trusted proof of payment. Saves the booking or starts the membership.
// myPOS needs the exact body "OK"; any other answer cancels the transaction,
// which is what happens to forged or wrong-amount notifications, and to
// payments for a day that filled up while the customer was paying.
import { CAPACITY, CURRENCY, planPrice } from '../../lib/catalogue.mjs';
import { BUSINESS } from '../../lib/business.mjs';
import { loadConfig, verifyCallback, money } from '../../lib/mypos.mjs';
import { parseOrderId, getStore, bookedCounts, findBooking, saveBooking, dayLabel, customerFrom } from '../../lib/schedule.mjs';
import { getMember, saveMember, newMember, memberUrl, inviteUrl, rewardInviter } from '../../lib/members.mjs';
import { readPairs, text, siteUrl } from '../../lib/http.mjs';
import { sendEmail } from '../../lib/notify-email.mjs';

export function checkNotification(pairs, cfg) {
  if (!verifyCallback(pairs, cfg.publicCert)) return { ok: false, reason: 'bad signature' };
  const d = Object.fromEntries(pairs);
  if (d.SID !== cfg.sid) return { ok: false, reason: 'wrong store' };
  if (d.IPCmethod !== 'IPCPurchaseNotify') return { ok: true, data: d, ignored: true };
  if (String(d.OrderID).startsWith(`${BUSINESS.orderPrefix}-REN-`)) return { ok: true, data: d, ignored: true };
  if (d.Currency !== CURRENCY) return { ok: false, reason: 'wrong currency' };
  const order = parseOrderId(d.OrderID);
  if (!order) return { ok: false, reason: 'unknown order' };
  const expected = order.type === 'membership' ? planPrice(order.plan, order.options).charge : order.service.payNow;
  if (money(Number(d.Amount)) !== money(expected)) return { ok: false, reason: 'amount mismatch' };
  if (order.type === 'membership' && !d.CardToken) return { ok: false, reason: 'card not stored' };
  return { ok: true, data: d, order };
}

/** Saves a paid booking. Returns 'saved', 'duplicate' (myPOS retry) or 'full'. */
export async function recordBooking(store, { service, day }, d, mode) {
  if (await findBooking(store, service, day, d.OrderID)) return 'duplicate';
  const counts = await bookedCounts(store, service.group);
  if ((counts[day] || 0) >= CAPACITY[service.group]) return 'full';
  await saveBooking(store, service, day, {
    id: d.OrderID,
    service: service.name,
    day,
    paid: d.Amount,
    kind: service.kind,
    customer: customerFrom(d),
    trnref: d.IPC_Trnref || '',
    createdAt: new Date().toISOString(),
    mode,
  });
  return 'saved';
}

/** Starts a membership. Returns 'saved' or 'duplicate'. */
export async function recordMembership(store, { plan, memberId, options, inviter }, d, mode) {
  if (await getMember(store, memberId)) return 'duplicate';
  const m = newMember({ id: memberId, plan, options, cardToken: d.CardToken, pan: d.PAN, customer: customerFrom(d), trnref: d.IPC_Trnref || '', invitedBy: inviter });
  m.mode = mode;
  await saveMember(store, m);
  if (inviter) await rewardInviter(store, inviter);
  return 'saved';
}

export default async req => {
  if (req.method !== 'POST') return text('Method not allowed', 405);

  let cfg;
  try {
    cfg = loadConfig();
  } catch (err) {
    console.error('myPOS config error:', err.message);
    return text('CONFIG ERROR', 500);
  }

  const pairs = await readPairs(req);
  const result = checkNotification(pairs, cfg);
  const d = Object.fromEntries(pairs);

  if (!result.ok) {
    console.warn(`notify REJECTED ${d.OrderID || '?'}: ${result.reason}`);
    return text('INVALID', 400);
  }
  if (result.ignored) return text('OK');

  const store = await getStore();
  const { order } = result;
  const customer = customerFrom(d);
  const test = cfg.mode === 'test' ? 'TEST MODE: no real money.\n\n' : '';

  if (order.type === 'membership') {
    if ((await recordMembership(store, order, d, cfg.mode)) === 'duplicate') return text('OK');
    const base = siteUrl(req);
    const { cars, billing } = order.options;
    const terms = `${cars} car${cars > 1 ? 's' : ''}, ${billing === 'year' ? 'annual' : 'monthly'}`;
    console.log(`MEMBER ${order.memberId} ${order.plan.name} ${terms} ${d.Amount} (${cfg.mode})`);
    await Promise.allSettled([
      sendEmail({
        subject: `New member: ${order.plan.name}, ${customer.name}`,
        text: `${test}Plan:      ${order.plan.name}, ${terms}\nPaid:      €${d.Amount}\nMember:    ${customer.name}\nEmail:     ${customer.email}\nPhone:     ${customer.phone}\nInvited:   ${order.inviter ? 'yes' : 'no'}\nReference: ${d.OrderID}`,
      }),
      customer.email && sendEmail({
        to: customer.email,
        subject: `Your ${order.plan.name} membership`,
        text: `Welcome to Complete Performance.\n\nYour membership:\n${memberUrl(base, order.memberId)}\n\nInvite a friend (half their first month, a full valet for you):\n${inviteUrl(base, order.memberId)}\n\n${BUSINESS.phoneDisplay}`,
      }),
    ]);
    return text('OK');
  }

  const status = await recordBooking(store, order, d, cfg.mode);
  if (status === 'full') {
    console.warn(`notify REJECTED ${d.OrderID}: ${order.day} is full, payment cancelled`);
    return text('FULL', 409);
  }
  if (status === 'duplicate') return text('OK');

  console.log(`BOOKED ${d.OrderID} ${order.service.name} ${order.day} ${d.Amount} (${cfg.mode})`);
  await sendEmail({
    subject: `New booking: ${order.service.name}, ${dayLabel(order.day)}`,
    text: `${test}Service:   ${order.service.name}\nDrop-off:  ${dayLabel(order.day)}\nPaid:      €${d.Amount}${order.service.kind === 'deposit' ? ' deposit' : ''}\nCustomer:  ${customer.name}\nEmail:     ${customer.email}\nPhone:     ${customer.phone}\nReference: ${d.OrderID}`,
  }).catch(err => console.error('email failed:', err.message));
  return text('OK');
};

export const config = { path: '/api/mypos/notify' };
