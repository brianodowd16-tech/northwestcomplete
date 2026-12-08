// POST /api/checkout
// Validates a booking or bill payment, prices it from the catalogue and
// returns the signed myPOS form the browser submits to the payment page.
import { findService, CURRENCY, INVOICE_MIN, INVOICE_MAX } from '../../lib/catalogue.mjs';
import { loadConfig, buildPurchase, newOrderId, clean, money } from '../../lib/mypos.mjs';
import { siteUrl, json } from '../../lib/http.mjs';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validate(body) {
  const errors = [];
  const customer = {
    name: clean(body.name, 80),
    email: clean(body.email, 100),
    phone: clean(body.phone, 30),
  };
  if (customer.name.length < 2) errors.push('name');
  if (!EMAIL_RE.test(customer.email)) errors.push('email');
  const phoneOk = customer.phone.replace(/\D/g, '').length >= 7;

  if (body.type === 'invoice') {
    if (customer.phone && !phoneOk) errors.push('phone');
    const invoice = clean(body.invoice, 30).toUpperCase().replace(/[^A-Z0-9]/g, '');
    const amount = Number(String(body.amount ?? '').replace(',', '.'));
    if (!invoice) errors.push('invoice');
    if (!Number.isFinite(amount) || amount < INVOICE_MIN || amount > INVOICE_MAX) errors.push('amount');
    if (errors.length) return { errors };
    return {
      customer,
      orderId: newOrderId(`INV-${invoice}`),
      amount: Math.round(amount * 100) / 100,
      item: `Invoice ${invoice}`,
      note: `Bill payment, invoice ${invoice}`,
    };
  }

  if (!phoneOk) errors.push('phone');
  const service = findService(body.service);
  if (!service) errors.push('service');
  else if (!service.payNow) errors.push('service-no-payment');
  if (errors.length) return { errors };

  const label = service.kind === 'deposit' ? `${service.name} – booking deposit` : service.name;
  const details = [body.date && `pref ${clean(body.date, 10)}`, clean(body.notes, 120)].filter(Boolean).join(', ');
  return {
    customer,
    orderId: newOrderId(service.id.toUpperCase()),
    amount: service.payNow,
    item: label,
    note: details ? `${label} (${details})` : label,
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

  const order = validate(body || {});
  if (order.errors) return json({ error: 'Please check the highlighted fields.', fields: order.errors }, 422);

  let cfg;
  try {
    cfg = loadConfig();
  } catch (err) {
    console.error('myPOS config error:', err.message);
    return json({ error: 'Online payments are temporarily unavailable. Please call us.' }, 503);
  }

  const base = siteUrl(req);
  const fields = buildPurchase(cfg, {
    orderId: order.orderId,
    amount: order.amount,
    currency: CURRENCY,
    item: order.item,
    note: order.note,
    customer: order.customer,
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
