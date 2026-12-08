// POST /api/mypos/notify
// Server-to-server payment confirmation from myPOS (IPCPurchaseNotify): the
// only trusted proof of payment. A verified payment is saved as a booking.
// myPOS needs the exact body "OK"; any other answer cancels the transaction,
// which is what happens to forged or wrong-amount notifications, and to
// payments for a day that filled up while the customer was paying.
import { CAPACITY, CURRENCY } from '../../lib/catalogue.mjs';
import { loadConfig, verifyCallback, money } from '../../lib/mypos.mjs';
import { parseOrderId, bookingStore, bookedCounts, findBooking, saveBooking, dayLabel } from '../../lib/schedule.mjs';
import { readPairs, text } from '../../lib/http.mjs';
import { sendOwnerEmail } from '../../lib/notify-email.mjs';

export function checkNotification(pairs, cfg) {
  if (!verifyCallback(pairs, cfg.publicCert)) return { ok: false, reason: 'bad signature' };
  const d = Object.fromEntries(pairs);
  if (d.SID !== cfg.sid) return { ok: false, reason: 'wrong store' };
  if (d.IPCmethod !== 'IPCPurchaseNotify') return { ok: true, data: d, ignored: true };
  if (d.Currency !== CURRENCY) return { ok: false, reason: 'wrong currency' };
  const order = parseOrderId(d.OrderID);
  if (!order) return { ok: false, reason: 'unknown order' };
  if (money(Number(d.Amount)) !== money(order.service.payNow)) return { ok: false, reason: 'amount mismatch' };
  return { ok: true, data: d, order };
}

/** Saves the booking. Returns 'saved', 'duplicate' (myPOS retry) or 'full'. */
export async function recordBooking(store, order, d, mode) {
  if (await findBooking(store, order, d.OrderID)) return 'duplicate';
  const counts = await bookedCounts(store, order.service.group);
  if ((counts[order.day] || 0) >= CAPACITY[order.service.group]) return 'full';
  await saveBooking(store, order, {
    orderId: d.OrderID,
    service: order.service.name,
    day: order.day,
    amount: d.Amount,
    kind: order.service.kind,
    trnref: d.IPC_Trnref || '',
    paidAt: new Date().toISOString(),
    mode,
  });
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
  if (result.ignored) {
    console.log(`notify ${d.IPCmethod} ${d.OrderID || ''} acknowledged`);
    return text('OK');
  }

  const status = await recordBooking(await bookingStore(), result.order, d, cfg.mode);
  if (status === 'full') {
    console.warn(`notify REJECTED ${d.OrderID}: ${result.order.day} is full, payment cancelled`);
    return text('FULL', 409);
  }
  if (status === 'duplicate') return text('OK');

  const { service, day } = result.order;
  console.log(`BOOKED ${d.OrderID} ${service.name} ${day} ${d.Amount} ${d.Currency} trnref=${d.IPC_Trnref} (${cfg.mode})`);
  try {
    await sendOwnerEmail({
      subject: `New booking: ${service.name}, ${dayLabel(day)}`,
      text: [
        cfg.mode === 'test' ? 'TEST MODE: no real money.\n' : '',
        `Service:    ${service.name}`,
        `Drop-off:   ${dayLabel(day)}`,
        `Paid:       €${d.Amount}${service.kind === 'deposit' ? ' deposit' : ''}`,
        `Reference:  ${d.OrderID}`,
        `myPOS ref:  ${d.IPC_Trnref || '-'}`,
        '',
        'Customer name and email are on this transaction in myPOS.',
      ].join('\n'),
    });
  } catch (err) {
    // The booking is saved either way; never fail a payment over an email.
    console.error('owner email failed:', err.message);
  }
  return text('OK');
};

export const config = { path: '/api/mypos/notify' };
