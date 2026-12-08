// GET /api/schedule?key=<OWNER_KEY>
// Owner's view: upcoming bookings and memberships. Bookmark it on your phone.
// Set OWNER_KEY in Netlify to a long random string; without it the page is off.
import crypto from 'node:crypto';
import { getStore, upcomingBookings, today, dayLabel } from '../../lib/schedule.mjs';
import { allMembers } from '../../lib/members.mjs';
import { findPlan } from '../../lib/catalogue.mjs';

const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const same = (a, b) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));

export default async req => {
  const key = process.env.OWNER_KEY;
  const given = new URL(req.url).searchParams.get('key') || '';
  if (!key || !same(given, key)) return new Response('Not found', { status: 404 });

  const store = await getStore();
  const bookings = await upcomingBookings(store, today());
  const members = (await allMembers(store)).filter(m => m.status !== 'ended');
  const contact = c => `${esc(c?.name)}<br><a href="tel:${esc(c?.phone)}">${esc(c?.phone)}</a> <a href="mailto:${esc(c?.email)}">${esc(c?.email)}</a>`;

  const days = [...Map.groupBy(bookings, b => b.day)].map(([day, list]) => `
    <h3>${esc(dayLabel(day))} <span>${list.length}</span></h3>
    <table>${list.map(b => `<tr><td>${esc(b.service)}<br><small>${b.kind === 'membership' ? 'Member' : `€${esc(b.paid)}${b.kind === 'deposit' ? ' deposit' : ''}`}${b.mode === 'test' ? ' · test' : ''}</small></td><td>${contact(b.customer)}</td></tr>`).join('')}</table>`).join('');

  const mem = members.map(m => `<tr><td>${esc(findPlan(m.plan)?.name)}<br><small>${esc(m.status)} · renews ${esc(m.nextChargeAt.slice(0, 10))}</small></td><td>${contact(m.customer)}</td></tr>`).join('');

  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>Schedule</title>
<style>body{font:15px/1.45 system-ui,sans-serif;margin:0 auto;max-width:760px;padding:16px;color:#111}h2{font-size:20px;margin:28px 0 4px}
h3{font-size:15px;margin:20px 0 4px;border-bottom:2px solid #111;padding-bottom:4px}h3 span{float:right;color:#666;font-weight:400}
table{width:100%;border-collapse:collapse}td{padding:7px 4px;border-bottom:1px solid #ddd;vertical-align:top;width:50%}small{color:#666}a{color:#111}</style>
</head><body><h2>Bookings</h2>${days || '<p>None yet.</p>'}<h2>Members (${members.length})</h2><table>${mem || '<tr><td>None yet.</td></tr>'}</table></body></html>`;
  return new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });
};

export const config = { path: '/api/schedule' };
