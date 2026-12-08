// Sends a signed payment request – built exactly as the site builds it – to myPOS
// and reports whether myPOS accepts it (opens the card page) or rejects it.
//   npm run check:sandbox                       → uses the public sandbox credentials
//   MYPOS_CONFIG_PACK=... npm run check:sandbox → checks your own (test-mode) store
// Nothing is charged: the check stops at the card-entry page.
import checkout from '../netlify/functions/checkout.mjs';

process.env.SITE_URL ||= 'https://example.com';

async function check(label, payload) {
  const res = await checkout(new Request('https://example.com/api/checkout', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
  }));
  const data = await res.json();
  if (!res.ok) throw new Error(`${label}: checkout refused – ${JSON.stringify(data)}`);

  const mypos = await fetch(data.action, {
    method: 'POST',
    redirect: 'manual',
    headers: { 'content-type': 'application/x-www-form-urlencoded; charset=UTF-8' },
    body: new URLSearchParams(data.fields),
  });
  const location = mypos.headers.get('location') || '';
  const body = mypos.status === 200 ? await mypos.text() : '';
  const error = /\(E_[A-Z_]+\)/.exec(body)?.[0];
  const ok = mypos.status === 302 && /\/pmnt/.test(location);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}: ${data.orderId} €${data.amount} (${data.mode}) → ${ok ? 'myPOS payment page' : error || `HTTP ${mypos.status} ${location}`}`);
  return ok;
}

const results = [
  await check('booking (full price)', { type: 'booking', service: 'full-valet', name: 'Seán Ó Briain', email: 'test@example.com', phone: '087 123 4567', date: '2026-12-12', notes: '2019 Golf – swirl marks' }),
  await check('booking (deposit)', { type: 'booking', service: 'remap', name: 'Test Customer', email: 'test@example.com', phone: '0871234567' }),
  await check('bill payment', { type: 'invoice', invoice: 'inv-1042', amount: '245.50', name: 'Áine Test', email: 'test@example.com' }),
];
process.exit(results.every(Boolean) ? 0 : 1);
