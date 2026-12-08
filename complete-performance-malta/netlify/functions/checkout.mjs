// POST /api/checkout  { service, day }  or  { plan }
// Prices the order from the catalogue and returns the signed myPOS form the
// browser submits to the payment page. Memberships also store the card for
// monthly billing.
import { findService, findPlan, planPrice, MAX_CARS, CURRENCY } from '../../lib/catalogue.mjs';
import { BUSINESS } from '../../lib/business.mjs';
import { loadConfig, buildPurchase, newOrderId, money } from '../../lib/mypos.mjs';
import { bookableDays, getStore, bookedCounts, isFull, dayLabel } from '../../lib/schedule.mjs';
import { newMemberId, validInviter } from '../../lib/members.mjs';
import { siteUrl, json } from '../../lib/http.mjs';

const P = BUSINESS.orderPrefix;

export async function validate(body, store) {
  if (body.plan !== undefined) {
    const plan = findPlan(body.plan);
    if (!plan) return { error: 'Unknown membership.' };
    const cars = Number(body.cars || 1);
    if (!Number.isInteger(cars) || cars < 1 || cars > MAX_CARS) return { error: `1 to ${MAX_CARS} cars. For more, call us.` };
    const billing = body.billing === 'year' ? 'year' : 'month';
    const inviter = body.invite ? await validInviter(store, body.invite) : null;
    const price = planPrice(plan, { cars, billing, invited: Boolean(inviter) });
    const terms = `${cars} car${cars > 1 ? 's' : ''}, ${billing === 'year' ? 'annual' : 'monthly'}`;
    return {
      orderId: newOrderId(P, 'SUB', plan.id, newMemberId(), `${cars}${billing === 'year' ? 'Y' : 'M'}`, inviter || 'X'),
      amount: price.charge,
      item: `${plan.name} membership, ${terms}`,
      note: `${plan.name} membership, ${terms}${inviter ? ', invited' : ''}`,
      storeCard: true,
    };
  }

  const service = findService(body.service);
  if (!service) return { error: 'Unknown service.' };
  const day = String(body.day || '');
  if (!bookableDays().includes(day)) return { error: 'That day can’t be booked. Please pick another.' };
  if (isFull(await bookedCounts(store, service.group), service.group, day)) {
    return { error: 'That day has just been booked up. Please pick another.' };
  }
  const label = service.kind === 'deposit' ? `${service.name} (deposit)` : service.name;
  return {
    orderId: newOrderId(P, service.id, day.replace(/-/g, '')),
    amount: service.payNow,
    item: label,
    note: `${label}, drop-off ${dayLabel(day)}`,
    storeCard: false,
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

  const order = await validate(body || {}, await getStore());
  if (order.error) return json({ error: order.error }, 422);

  let cfg;
  try {
    cfg = loadConfig();
  } catch (err) {
    console.error('myPOS config error:', err.message);
    return json({ error: 'Online payment is unavailable right now. Please call us.' }, 503);
  }

  const base = siteUrl(req);
  const fields = buildPurchase(cfg, {
    orderId: order.orderId,
    amount: order.amount,
    currency: CURRENCY,
    item: order.item,
    note: order.note,
    storeCard: order.storeCard,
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
