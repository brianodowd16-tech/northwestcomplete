// GET|POST /api/mypos/return/ok and /api/mypos/return/cancel
// Where myPOS sends the customer's browser after paying or cancelling.
// Display only: the payment itself is confirmed by /api/mypos/notify.
import { readPairs } from '../../lib/http.mjs';

export default async (req, context) => {
  const pairs = await readPairs(req);
  const d = Object.fromEntries(pairs.map(([k, v]) => [k.toLowerCase(), v]));
  const ref = String(d.orderid || '').replace(/[^A-Za-z0-9-]/g, '').slice(0, 80);
  const page = context.params?.status === 'ok' ? '/payment/success/' : '/payment/cancelled/';
  const location = ref ? `${page}?ref=${encodeURIComponent(ref)}` : page;
  return new Response(null, { status: 303, headers: { location, 'cache-control': 'no-store' } });
};

export const config = { path: '/api/mypos/return/:status' };
