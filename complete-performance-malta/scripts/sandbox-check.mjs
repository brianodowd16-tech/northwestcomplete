// Sends a signed payment request – built exactly as the site builds it – to myPOS
// and reports whether myPOS accepts it (opens the card page) or rejects it.
//   npm run check:sandbox                       → uses the public sandbox credentials
//   MYPOS_CONFIG_PACK=... npm run check:sandbox → checks your own (test-mode) store
// Nothing is charged: the check stops at the card-entry page.
import checkout from '../netlify/functions/checkout.mjs';
import { bookableDays } from '../lib/schedule.mjs';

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

const day = bookableDays()[0];
const results = [
  await check('full-price booking', { service: 'full-valet', day }),
  await check('deposit booking', { service: 'remap', day }),
  await check('membership, 2 cars, annual (stores card)', { plan: 'concierge', cars: 2, billing: 'year' }),
];
process.exit(results.every(Boolean) ? 0 : 1);
