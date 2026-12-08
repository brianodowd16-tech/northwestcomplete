// GET|POST /api/mypos/return/ok and /api/mypos/return/cancel
// Where myPOS sends the customer's browser after paying or cancelling.
// Display only: payments are confirmed by /api/mypos/notify.
import { readPairs } from '../../lib/http.mjs';
import { parseOrderId, dayLabel } from '../../lib/schedule.mjs';
import { memberToken } from '../../lib/members.mjs';

export default async (req, context) => {
  const pairs = await readPairs(req);
  const d = Object.fromEntries(pairs.map(([k, v]) => [k.toLowerCase(), v]));
  const ref = String(d.orderid || '').replace(/[^A-Za-z0-9-]/g, '').slice(0, 80);
  const order = parseOrderId(ref);
  const ok = context.params?.status === 'ok';

  let location;
  if (ok && order?.type === 'membership') {
    location = `/member/?m=${memberToken(order.memberId)}&welcome=1`;
  } else {
    const q = new URLSearchParams();
    if (ref) q.set('ref', ref);
    if (ok && order?.type === 'booking') {
      q.set('service', order.service.name);
      q.set('day', dayLabel(order.day));
    }
    const page = ok ? '/payment/success/' : '/payment/cancelled/';
    location = q.size ? `${page}?${q}` : page;
  }
  return new Response(null, { status: 303, headers: { location, 'cache-control': 'no-store' } });
};

export const config = { path: '/api/mypos/return/:status' };
