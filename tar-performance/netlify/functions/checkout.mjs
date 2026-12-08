// POST /api/checkout  { service, day }
// Checks the day is free, prices the booking from the catalogue and returns
// the signed myPOS form the browser submits to the payment page.
import { findService, CURRENCY } from '../../lib/catalogue.mjs';
import { loadConfig, buildPurchase, newOrderId, money } from '../../lib/mypos.mjs';
import { bookableDays, bookingStore, bookedCounts, isFull, dayLabel } from '../../lib/schedule.mjs';
import { siteUrl, json } from '../../lib/http.mjs';

export async function validate(body, store) {
  const service = findService(body.service);
  if (!service) return { error: 'Unknown service.' };
  const day = String(body.day || '');
  if (!bookableDays().includes(day)) return { error: 'That day can’t be booked. Please pick another.' };
  if (isFull(await bookedCounts(store, service.group), service.group, day)) {
    return { error: 'That day has just been booked up. Please pick another.' };
  }

  const label = service.kind === 'deposit' ? `${service.name} (deposit)` : service.name;
  return {
    service,
    day,
    orderId: newOrderId(service.id, day),
    amount: service.payNow,
    item: label,
    note: `${label}, drop-off ${dayLabel(day)}`,
  };
}

export default async req => {
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  let body;
  try {
    body = await req.json();
  } catch {
    return json({ error: 'Invalid request' }, 400);
  }

  const order = await validate(body || {}, await bookingStore());
  if (order.error) return json({ error: order.error }, 422);

  let cfg;
  try {
    cfg = loadConfig();
  } catch (err) {
    console.error('myPOS config error:', err.message);
    return json({ error: 'Online booking is unavailable right now. Please call us.' }, 503);
  }

  const base = siteUrl(req);
  const fields = buildPurchase(cfg, {
    orderId: order.orderId,
    amount: order.amount,
    currency: CURRENCY,
    item: order.item,
    note: order.note,
    urls: {
      ok: `${base}/api/mypos/return/ok`,
      cancel: `${base}/api/mypos/return/cancel`,
      notify: `${base}/api/mypos/notify`,
    },
  });

  console.log(`checkout ${order.orderId} ${money(order.amount)} ${CURRENCY} (${cfg.mode})`);
  return json({ action: cfg.url, fields, orderId: order.orderId, amount: money(order.amount), mode: cfg.mode });
};

export const config = { path: '/api/checkout' };
