// POST /api/mypos/notify
// Server-to-server payment confirmation from myPOS (IPCPurchaseNotify).
// This – not the customer's browser redirect – is the trusted proof of payment.
// myPOS needs the exact body "OK"; anything else cancels the transaction,
// which is what we want for a forged or tampered notification.
import { findService, CURRENCY } from '../../lib/catalogue.mjs';
import { loadConfig, verifyCallback, money } from '../../lib/mypos.mjs';
import { readPairs, text } from '../../lib/http.mjs';
import { sendOwnerEmail } from '../../lib/notify-email.mjs';

/** Amount we expect for an order reference, or null when the customer chose it (bill payments). */
export function expectedAmount(orderId) {
  const m = /^TAR-(.+)-[A-Z0-9]+$/.exec(orderId || '');
  if (!m) return undefined;
  if (m[1].startsWith('INV-')) return null;
  const service = findService(m[1].toLowerCase());
  return service ? money(service.payNow) : undefined;
}

export function checkNotification(pairs, cfg) {
  if (!verifyCallback(pairs, cfg.publicCert)) return { ok: false, reason: 'bad signature' };
  const d = Object.fromEntries(pairs);
  if (d.SID !== cfg.sid) return { ok: false, reason: 'wrong store' };
  if (d.IPCmethod !== 'IPCPurchaseNotify') return { ok: true, data: d, ignored: true };
  if (d.Currency !== CURRENCY) return { ok: false, reason: 'wrong currency' };
  const expected = expectedAmount(d.OrderID);
  if (expected === undefined) return { ok: false, reason: 'unknown order' };
  if (expected !== null && money(Number(d.Amount)) !== expected) return { ok: false, reason: 'amount mismatch' };
  return { ok: true, data: d };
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

  console.log(`PAID ${d.OrderID} ${d.Amount} ${d.Currency} trnref=${d.IPC_Trnref} (${cfg.mode})`);
  try {
    await sendOwnerEmail({
      subject: `Payment received: €${d.Amount} – ${d.OrderID}`,
      text: [
        `A payment has been confirmed by myPOS${cfg.mode === 'test' ? ' (TEST MODE – no real money)' : ''}.`,
        '',
        `Order ref:   ${d.OrderID}`,
        `Amount:      ${d.Amount} ${d.Currency}`,
        `myPOS ref:   ${d.IPC_Trnref || '-'}`,
        `Date/time:   ${d.RequestDateTime || '-'}`,
        '',
        'The customer\'s booking details are in your Netlify Forms inbox under the same order ref.',
      ].join('\n'),
    });
  } catch (err) {
    // Never fail the payment because an email could not be sent.
    console.error('owner email failed:', err.message);
  }
  return text('OK');
};

export const config = { path: '/api/mypos/notify' };
