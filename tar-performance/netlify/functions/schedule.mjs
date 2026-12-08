// GET /api/schedule?key=<OWNER_KEY>
// Owner's list of upcoming paid bookings. Bookmark it on your phone.
// Set OWNER_KEY in Netlify to a long random string; without it the page is off.
import { bookingStore, upcomingBookings, todayInIreland, dayLabel } from '../../lib/schedule.mjs';

const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

export default async req => {
  const key = process.env.OWNER_KEY;
  if (!key || new URL(req.url).searchParams.get('key') !== key) return new Response('Not found', { status: 404 });

  const bookings = await upcomingBookings(await bookingStore(), todayInIreland());
  const byDay = Map.groupBy(bookings, b => b.day);
  const sections = [...byDay].map(([day, list]) => `
    <h2>${esc(dayLabel(day))} <span>${list.length}</span></h2>
    <table>${list.map(b => `
      <tr><td>${esc(b.service)}</td><td>€${esc(b.amount)}${b.kind === 'deposit' ? ' dep.' : ''}</td><td>${esc(b.orderId)}${b.mode === 'test' ? ' (test)' : ''}</td></tr>`).join('')}
    </table>`).join('');

  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>Bookings</title>
<style>body{font:15px/1.5 system-ui,sans-serif;margin:0 auto;max-width:720px;padding:16px;color:#111}h1{font-size:20px}
h2{font-size:16px;margin:24px 0 6px;border-bottom:2px solid #111;padding-bottom:4px}h2 span{float:right;color:#666;font-weight:400}
table{width:100%;border-collapse:collapse}td{padding:6px 4px;border-bottom:1px solid #ddd;vertical-align:top}td:last-child{color:#666;font-size:12px;word-break:break-all}</style>
</head><body><h1>Upcoming bookings</h1>${sections || '<p>No bookings yet.</p>'}</body></html>`;
  return new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });
};

export const config = { path: '/api/schedule' };
