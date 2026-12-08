import { CONFIG, EXPERIENCES, FOCUS, ADDONS, quote, occupiedSlots, addDays, todayISO, daysBetween, fmtEUR, summarise } from '../public/js/catalog.js';
import { myposEnabled, purchaseParams, verify, autoPostPage } from './mypos.js';

const now = () => Date.now();
const json = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers } });
const bad = (msg, status = 400) => json({ error: msg }, status);
const rand = (n, alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789') => Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => alphabet[b % alphabet.length]).join('');
const token = () => rand(32, 'abcdefghijklmnopqrstuvwxyz0123456789');
const cents = (eur) => Math.round(eur * 100);
const eur = (c) => fmtEUR(c / 100);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const emailOk = (e) => typeof e === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e) && e.length < 200;
const clean = (s, n = 500) => String(s ?? '').trim().slice(0, n);
const parseJSON = (s, d) => { try { return JSON.parse(s); } catch { return d; } };
const site = (env, req) => env.SITE_URL && !req?.url.includes('localhost') && !req?.url.includes('127.0.0.1') ? env.SITE_URL : new URL(req?.url || env.SITE_URL).origin;

async function log(env, type, ref, data) {
  await env.DB.prepare('INSERT INTO events (at,type,ref,data) VALUES (?,?,?,?)').bind(now(), type, ref || null, JSON.stringify(data || {})).run();
}

// ---------------- availability ----------------
const ACTIVE = `(b.status IN ('confirmed','completed') OR (b.status='hold' AND b.hold_expires > ?))`;

async function usage(env, from, to, excludeId = '') {
  const rows = (await env.DB.prepare(`SELECT s.date, s.slot, COUNT(*) n FROM slots s JOIN bookings b ON b.id=s.booking_id
     WHERE s.date BETWEEN ? AND ? AND b.id != ? AND ${ACTIVE} GROUP BY s.date, s.slot`).bind(from, to, excludeId, now()).all()).results;
  const blocks = (await env.DB.prepare('SELECT date, slot, reason FROM blackouts WHERE date BETWEEN ? AND ?').bind(from, to).all()).results;
  const used = {};
  for (const r of rows) used[`${r.date}|${r.slot}`] = r.n;
  for (const b of blocks) for (const sl of b.slot ? [b.slot] : ['am', 'pm']) used[`${b.date}|${sl}`] = CONFIG.vessels;
  return used;
}

async function conflicts(env, pairs, excludeId) {
  if (!pairs.length) return [];
  const dates = pairs.map((p) => p[0]).sort();
  const used = await usage(env, dates[0], dates[dates.length - 1], excludeId);
  return pairs.filter(([d, s]) => (used[`${d}|${s}`] || 0) >= CONFIG.vessels);
}

async function availability(env, from, days) {
  const to = addDays(from, days - 1);
  const used = await usage(env, from, to);
  const out = {};
  for (let i = 0; i < days; i++) {
    const d = addDays(from, i);
    out[d] = { am: CONFIG.vessels - (used[`${d}|am`] || 0), pm: CONFIG.vessels - (used[`${d}|pm`] || 0) };
  }
  return out;
}

// ---------------- promos ----------------
async function promoPct(env, code) {
  code = clean(code, 40).toUpperCase();
  if (!code) return 0;
  const fixed = parseJSON(env.PROMO_CODES || '{}', {});
  if (fixed[code]) return Number(fixed[code]);
  const lead = await env.DB.prepare('SELECT promo_expires FROM leads WHERE promo_code=?').bind(code).first();
  return lead && lead.promo_expires > now() ? 5 : 0;
}

function sanitizeState(s = {}) {
  return {
    experience: EXPERIENCES[s.experience] ? s.experience : 'gozo',
    focus: FOCUS[s.focus] ? s.focus : '',
    date: /^\d{4}-\d{2}-\d{2}$/.test(s.date || '') ? s.date : '',
    slot: s.slot === 'pm' ? 'pm' : 'am',
    nights: Math.max(0, Math.min(30, parseInt(s.nights) || 0)),
    guests: Math.max(1, Math.min(20, parseInt(s.guests) || 2)),
    addons: Array.isArray(s.addons) ? s.addons.filter((a) => ADDONS.some((x) => x.id === a)).slice(0, 20) : [],
  };
}

// ---------------- email ----------------
function layout(env, title, body, cta) {
  return `<!doctype html><body style="margin:0;background:#f4efe6;font-family:Georgia,serif;color:#0b1d2a">
<table width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 12px">
<table width="560" cellpadding="0" cellspacing="0" style="max-width:560px;background:#fff;border-radius:14px;overflow:hidden">
<tr><td style="background:#0b1d2a;color:#efe7da;padding:28px 32px;font-size:26px;letter-spacing:.5px">complete<span style="color:#c8a96a">.</span></td></tr>
<tr><td style="padding:32px;font:16px/1.6 -apple-system,Segoe UI,Helvetica,Arial,sans-serif">
<h1 style="font:400 26px Georgia,serif;margin:0 0 16px">${title}</h1>${body}
${cta ? `<p style="margin:28px 0"><a href="${cta.url}" style="background:#c8a96a;color:#0b1d2a;text-decoration:none;padding:14px 26px;border-radius:999px;font-weight:600;display:inline-block">${cta.label}</a></p>` : ''}
<p style="color:#6b7a86;font-size:13px;margin-top:32px">Reply to this email, or message me on WhatsApp at +${CONFIG.whatsapp}. It is my own phone.</p><p style="font:italic 20px Georgia,serif;margin:4px 0 0;color:#0b2545">Brían</p>
</td></tr></table></td></tr></table></body>`;
}

async function send(env, to, subject, html, extra = {}) {
  if (!to) return;
  if (!env.RESEND_API_KEY) { await log(env, 'email.preview', to, { subject }); return; }
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST', headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, 'content-type': 'application/json' },
    body: JSON.stringify({ from: env.EMAIL_FROM, to: [to], reply_to: env.OWNER_EMAIL, subject, html, ...extra }),
  });
  await log(env, r.ok ? 'email.sent' : 'email.failed', to, { subject, status: r.status });
}
const notifyOwner = (env, subject, html) => send(env, env.OWNER_EMAIL, `[complete.] ${subject}`, layout(env, subject, html));

const manageUrl = (env, b, req) => `${site(env, req)}/manage?ref=${b.ref}&t=${b.token}`;
function bookingTable(b) {
  const rows = [
    ['Reference', b.ref], ['Experience', summarise(stateOf(b))], ['Total', eur(b.total)], ['Paid', eur(b.paid)],
    ...(b.total - b.paid > 0 ? [['Balance', eur(b.total - b.paid)]] : []),
  ];
  return `<table style="width:100%;border-collapse:collapse;margin:16px 0">${rows.map(([k, v]) => `<tr><td style="padding:8px 0;color:#6b7a86;border-bottom:1px solid #eee">${k}</td><td style="padding:8px 0;text-align:right;border-bottom:1px solid #eee">${esc(v)}</td></tr>`).join('')}</table>`;
}
const stateOf = (b) => ({ experience: b.experience, focus: b.focus, date: b.start_date, slot: b.slot, nights: b.nights, guests: b.guests, addons: parseJSON(b.addons, []) });

// ---------------- leads ----------------
async function upsertLead(env, { email, name, phone, state, source = 'booking', message, value }) {
  const existing = await env.DB.prepare('SELECT * FROM leads WHERE email=?').bind(email).first();
  const t = now();
  if (existing) {
    const stage = ['won'].includes(existing.stage) ? existing.stage : state ? 'quoted' : existing.stage;
    await env.DB.prepare(`UPDATE leads SET name=COALESCE(NULLIF(?,''),name), phone=COALESCE(NULLIF(?,''),phone), state=COALESCE(?,state),
      stage=?, message=COALESCE(?,message), value=COALESCE(?,value), updated_at=?, flags=CASE WHEN stage IN ('lost') THEN '{}' ELSE flags END WHERE id=?`)
      .bind(name || '', phone || '', state ? JSON.stringify(state) : null, stage === 'lost' ? 'quoted' : stage, message || null, value ?? null, t, existing.id).run();
    return existing.id;
  }
  const id = token().slice(0, 20);
  await env.DB.prepare('INSERT INTO leads (id,email,name,phone,state,stage,source,message,value,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
    .bind(id, email, name || '', phone || '', state ? JSON.stringify(state) : null, state ? 'quoted' : 'new', source, message || null, value || 0, t, t).run();
  await log(env, 'lead.new', email, { source });
  return id;
}

// ---------------- payments ----------------
async function createPayment(env, booking, kind, amount) {
  const orderId = `${booking.ref}-${kind[0].toUpperCase()}${rand(4)}`;
  await env.DB.prepare('INSERT INTO payments (order_id,booking_id,kind,amount,status,created_at) VALUES (?,?,?,?,?,?)').bind(orderId, booking.id, kind, amount, 'pending', now()).run();
  return orderId;
}

async function finalizePayment(env, orderId, providerRef, req) {
  const p = await env.DB.prepare('SELECT * FROM payments WHERE order_id=?').bind(orderId).first();
  if (!p || p.status === 'paid') return p;
  await env.DB.prepare("UPDATE payments SET status='paid', provider_ref=? WHERE order_id=?").bind(providerRef || '', orderId).run();
  const b = await env.DB.prepare('SELECT * FROM bookings WHERE id=?').bind(p.booking_id).first();
  const wasHold = b.status === 'hold' || b.status === 'expired';
  if (b.status === 'expired') {
    // paid after the hold lapsed: reclaim the slots, flag if that overbooks
    const pairs = occupiedSlots(stateOf(b));
    const c = await conflicts(env, pairs, b.id);
    for (const [d, s] of pairs) await env.DB.prepare('INSERT INTO slots (booking_id,date,slot) VALUES (?,?,?)').bind(b.id, d, s).run();
    if (c.length) await notifyOwner(env, `Overbooking check needed: ${b.ref}`, `<p>Payment arrived after the hold expired and the slot was taken in the meantime: ${esc(JSON.stringify(c))}</p>`);
  }
  const extra = parseJSON((await env.DB.prepare('SELECT data FROM events WHERE type=? AND ref=? ORDER BY id DESC LIMIT 1').bind('addons.pending', orderId).first())?.data, null);
  if (extra) await env.DB.prepare('UPDATE bookings SET addons=?, total=? WHERE id=?').bind(JSON.stringify(extra.addons), extra.total, b.id).run();
  await env.DB.prepare("UPDATE bookings SET paid=paid+?, status=CASE WHEN status IN ('hold','expired') THEN 'confirmed' ELSE status END, updated_at=? WHERE id=?").bind(p.amount, now(), b.id).run();
  const nb = await env.DB.prepare('SELECT * FROM bookings WHERE id=?').bind(b.id).first();
  await log(env, 'payment.paid', nb.ref, { orderId, amount: p.amount, kind: p.kind });
  if (wasHold) {
    await env.DB.prepare("UPDATE leads SET stage='won', booking_ref=?, value=?, updated_at=? WHERE email=?").bind(nb.ref, nb.total, now(), nb.email).run();
    await send(env, nb.email, `Confirmed: ${EXPERIENCES[nb.experience].name}, ${nb.start_date} (${nb.ref})`, layout(env, `You’re booked, ${esc(nb.name.split(' ')[0])}.`,
      `<p>Your private ${esc(EXPERIENCES[nb.experience].name.toLowerCase())} is confirmed. I'll be in touch within the hour to go through the details with you: who is diving, any allergies, flight times, and anything you are celebrating.</p>${bookingTable(nb)}
       ${nb.total > nb.paid ? `<p>The balance of ${eur(nb.total - nb.paid)} is due by <b>${addDays(nb.start_date, -CONFIG.balanceDueDays)}</b>. I'll send you a payment link a week before that.</p>` : ''}
       <p>From your booking page you can add extras, change your date or download a calendar invite.</p>`, { url: manageUrl(env, nb, req), label: 'Manage your booking' }));
    await notifyOwner(env, `New booking ${nb.ref}: ${eur(nb.total)}`, `<p>${esc(nb.name)} · ${esc(nb.email)} · ${esc(nb.phone)}</p>${bookingTable(nb)}<p>Certification: ${esc(nb.cert)}<br>Notes: ${esc(nb.notes)}</p>`);
  } else {
    await send(env, nb.email, `Payment received: ${eur(p.amount)} (${nb.ref})`, layout(env, 'Thank you. Payment received.', bookingTable(nb), { url: manageUrl(env, nb, req), label: 'View booking' }));
  }
  return p;
}

// ---------------- booking ----------------
async function createBooking(env, req, body) {
  if (body.website) return bad('Rejected'); // honeypot
  const state = sanitizeState(body.state);
  const d = body.details || {};
  const name = clean(d.name, 120), email = clean(d.email, 200).toLowerCase(), phone = clean(d.phone, 40);
  if (name.length < 2) return bad('Please enter your full name');
  if (!emailOk(email)) return bad('Please enter a valid email');
  if (phone.replace(/\D/g, '').length < 7) return bad('Please enter a phone number we can reach you on');
  if (state.focus === 'scuba' && !clean(d.cert)) return bad('Please tell me your dive certification, or choose "None, I’d like a try-dive"');
  const pct = await promoPct(env, body.promo);
  const q = quote(state, { promoPct: pct });
  if (q.errors.length) return bad(q.errors[0]);
  const pairs = occupiedSlots(state);
  if ((await conflicts(env, pairs)).length) return bad('Those dates were just taken. Please choose another date.', 409);

  const id = crypto.randomUUID(), ref = `CH-${rand(6)}`, t = now();
  const b = {
    id, ref, token: token(), status: 'hold', experience: state.experience, focus: state.focus, start_date: state.date, end_date: q.endDate,
    slot: state.slot, nights: state.nights, guests: state.guests, addons: JSON.stringify(state.addons), name, email, phone,
    cert: clean(d.cert, 80), notes: clean(d.notes, 2000), total: cents(q.total), deposit: cents(q.deposit), promo: pct ? clean(body.promo, 40).toUpperCase() : null,
    discount: cents(q.discount), lead_id: body.leadId || null, hold_expires: t + CONFIG.holdMinutes * 60000, created_at: t, updated_at: t,
  };
  const cols = Object.keys(b);
  await env.DB.batch([
    env.DB.prepare(`INSERT INTO bookings (${cols}) VALUES (${cols.map(() => '?')})`).bind(...cols.map((k) => b[k])),
    ...pairs.map(([dd, s]) => env.DB.prepare('INSERT INTO slots (booking_id,date,slot) VALUES (?,?,?)').bind(id, dd, s)),
  ]);
  // optimistic concurrency: if a parallel request won the race, back out
  if (await overCapacity(env, pairs)) {
    await env.DB.batch([env.DB.prepare('DELETE FROM slots WHERE booking_id=?').bind(id), env.DB.prepare("UPDATE bookings SET status='expired' WHERE id=?").bind(id)]);
    return bad('Those dates were just taken. Please choose another date.', 409);
  }
  await upsertLead(env, { email, name, phone, state, value: b.total });
  await env.DB.prepare("UPDATE leads SET stage='checkout', updated_at=? WHERE email=? AND stage!='won'").bind(t, email).run();
  const orderId = await createPayment(env, b, 'deposit', b.deposit);
  await log(env, 'booking.hold', ref, { total: b.total });
  return json({ ref, token: b.token, payUrl: `/api/pay/${orderId}`, demo: !myposEnabled(env) });
}

async function overCapacity(env, pairs) {
  const dates = pairs.map((p) => p[0]).sort();
  const used = await usage(env, dates[0], dates[dates.length - 1]);
  return pairs.some(([d, s]) => (used[`${d}|${s}`] || 0) > CONFIG.vessels);
}

async function getBooking(env, url) {
  const ref = url.searchParams.get('ref'), t = url.searchParams.get('t');
  if (!ref || !t) return null;
  const b = await env.DB.prepare('SELECT * FROM bookings WHERE ref=? AND token=?').bind(ref, t).first();
  return b || null;
}

function publicBooking(b) {
  const days = daysBetween(todayISO(), b.start_date);
  return {
    ref: b.ref, status: b.status, state: stateOf(b), summary: summarise(stateOf(b)), name: b.name, email: b.email, phone: b.phone,
    total: b.total / 100, paid: b.paid / 100, balance: (b.total - b.paid) / 100, endDate: b.end_date, daysOut: days,
    balanceDueDate: addDays(b.start_date, -CONFIG.balanceDueDays), refundDue: b.refund_due / 100,
    can: {
      cancelRefund: b.status === 'confirmed' && days >= CONFIG.freeCancelDays,
      cancel: ['confirmed', 'hold'].includes(b.status) && days > 0,
      reschedule: b.status === 'confirmed' && days >= CONFIG.rescheduleDays && b.reschedules < 2,
      pay: ['confirmed', 'hold'].includes(b.status) && b.total > b.paid,
      addons: b.status === 'confirmed' && days >= 2,
    },
  };
}

async function bookingAction(env, req, body) {
  const b = await env.DB.prepare('SELECT * FROM bookings WHERE ref=? AND token=?').bind(clean(body.ref, 20), clean(body.t, 64)).first();
  if (!b) return bad('Booking not found', 404);
  const pb = publicBooking(b);
  const t = now();
  switch (body.action) {
    case 'pay': {
      if (!pb.can.pay) return bad('Nothing to pay');
      if (b.status === 'hold') { // re-open hold if needed
        await env.DB.prepare('UPDATE bookings SET hold_expires=? WHERE id=?').bind(t + CONFIG.holdMinutes * 60000, b.id).run();
        const p = await env.DB.prepare("SELECT order_id FROM payments WHERE booking_id=? AND kind='deposit' AND status='pending' ORDER BY created_at DESC").bind(b.id).first();
        if (p) return json({ payUrl: `/api/pay/${p.order_id}` });
      }
      const orderId = await createPayment(env, b, 'balance', b.total - b.paid);
      return json({ payUrl: `/api/pay/${orderId}` });
    }
    case 'cancel': {
      if (!pb.can.cancel) return bad('This booking can no longer be cancelled online. Please message me and I’ll sort it out.');
      const refund = b.status === 'confirmed' && pb.can.cancelRefund ? b.paid : 0;
      await env.DB.batch([
        env.DB.prepare("UPDATE bookings SET status='cancelled', refund_due=?, updated_at=? WHERE id=?").bind(refund, t, b.id),
        env.DB.prepare('DELETE FROM slots WHERE booking_id=?').bind(b.id),
      ]);
      await log(env, 'booking.cancelled', b.ref, { refund });
      await send(env, b.email, `Cancelled: ${b.ref}`, layout(env, 'Your booking is cancelled.', `<p>${refund ? `A full refund of ${eur(refund)} is on its way to your card. It usually arrives within 5–10 working days.` : b.paid ? 'This cancellation is inside the 45-day window, so the amount paid is non-refundable. Your concierge will contact you about any credit we can offer.' : 'Nothing was charged.'}</p><p>We hope to welcome you to Malta another time.</p>`));
      await notifyOwner(env, `Cancellation ${b.ref}${refund ? `: REFUND ${eur(refund)} due` : ''}`, `<p>${esc(b.name)} cancelled. ${refund ? `Issue a refund of <b>${eur(refund)}</b> in the myPOS dashboard, then mark it as refunded in the admin.` : 'No refund due.'}</p>`);
      return json({ ok: true, refund: refund / 100 });
    }
    case 'reschedule': {
      if (!pb.can.reschedule) return bad('Online date changes close 14 days before your trip. Message me and I’ll see what I can do.');
      const ns = { ...stateOf(b), date: clean(body.date, 10), slot: body.slot === 'pm' ? 'pm' : 'am' };
      const q = quote(ns, { promoPct: b.total ? Math.round((b.discount / (b.total + b.discount)) * 100) : 0 });
      if (q.errors.length) return bad(q.errors[0]);
      const pairs = occupiedSlots(ns);
      if ((await conflicts(env, pairs, b.id)).length) return bad('That date isn’t available. Please try another.', 409);
      const newTotal = Math.max(cents(q.total), b.paid); // never owe a refund on a reschedule
      await env.DB.batch([
        env.DB.prepare('DELETE FROM slots WHERE booking_id=?').bind(b.id),
        ...pairs.map(([d, s]) => env.DB.prepare('INSERT INTO slots (booking_id,date,slot) VALUES (?,?,?)').bind(b.id, d, s)),
        env.DB.prepare("UPDATE bookings SET start_date=?, end_date=?, slot=?, total=?, reschedules=reschedules+1, flags='{}', updated_at=? WHERE id=?").bind(ns.date, q.endDate, ns.slot, newTotal, t, b.id),
      ]);
      const nb = await env.DB.prepare('SELECT * FROM bookings WHERE id=?').bind(b.id).first();
      await send(env, b.email, `New date confirmed: ${ns.date} (${b.ref})`, layout(env, 'Your new date is confirmed.', bookingTable(nb), { url: manageUrl(env, nb, req), label: 'View booking' }));
      await notifyOwner(env, `Rescheduled ${b.ref}: ${b.start_date} → ${ns.date}`, bookingTable(nb));
      return json({ ok: true });
    }
    case 'addons': {
      if (!pb.can.addons) return bad('Extras can be added up to 2 days before your trip');
      const current = parseJSON(b.addons, []);
      const add = (body.addons || []).filter((a) => ADDONS.some((x) => x.id === a) && !current.includes(a));
      if (!add.length) return bad('Choose at least one new extra');
      const ns = { ...stateOf(b), addons: [...current, ...add] };
      const before = quote(stateOf(b), { now: b.created_at }).subtotal, after = quote(ns, { now: b.created_at }).subtotal;
      const delta = cents(after - before);
      const orderId = await createPayment(env, b, 'extras', delta);
      await log(env, 'addons.pending', orderId, { addons: ns.addons, total: b.total + delta });
      return json({ payUrl: `/api/pay/${orderId}`, amount: delta / 100 });
    }
  }
  return bad('Unknown action');
}

function ics(b) {
  const x = EXPERIENCES[b.experience];
  const d = b.start_date.replace(/-/g, '');
  const timed = x.kind === 'day';
  const start = timed ? `${d}T090000` : d;
  const end = timed ? `${d}T170000` : b.end_date.replace(/-/g, '');
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//complete.holiday//EN', 'BEGIN:VEVENT', `UID:${b.ref}@complete.holiday`, `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, '').slice(0, 15)}Z`,
    timed ? `DTSTART;TZID=Europe/Malta:${start}` : `DTSTART;VALUE=DATE:${start}`, timed ? `DTEND;TZID=Europe/Malta:${end}` : `DTEND;VALUE=DATE:${end}`,
    `SUMMARY:complete. ${x.name} (${b.ref})`, `LOCATION:${CONFIG.harbour}`, `DESCRIPTION:${summarise(stateOf(b))}. Brían will confirm your pick-up time.`, 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
}

// ---------------- automation (cron) ----------------
async function setFlag(env, table, id, flag) {
  await env.DB.prepare(`UPDATE ${table} SET flags=json_set(COALESCE(flags,'{}'), '$.${flag}', 1) WHERE id=?`).bind(id).run();
}

export async function runPipeline(env) {
  const t = now(), today = todayISO(t), base = env.SITE_URL;
  // 1. release expired holds
  const expired = (await env.DB.prepare("SELECT id, ref FROM bookings WHERE status='hold' AND hold_expires < ?").bind(t).all()).results;
  for (const b of expired) {
    await env.DB.batch([env.DB.prepare("UPDATE bookings SET status='expired' WHERE id=?").bind(b.id), env.DB.prepare('DELETE FROM slots WHERE booking_id=?').bind(b.id)]);
  }
  // 2. abandoned-quote recovery
  const leads = (await env.DB.prepare("SELECT * FROM leads WHERE stage IN ('new','quoted','checkout') AND updated_at < ?").bind(t - 3600000).all()).results;
  for (const l of leads) {
    const f = parseJSON(l.flags, {}), st = parseJSON(l.state, null), first = esc((l.name || '').split(' ')[0] || 'there');
    const resume = `${base}/?resume=${l.id}#book`;
    if (!f.a1 && l.source !== 'enquiry') {
      await send(env, l.email, 'Your Malta plan is saved', layout(env, `Your plan is saved, ${first}`,
        `<p>I've kept your plan${st ? `: <b>${esc(summarise(st))}</b>` : ''}. You can pick up where you left off, and cancel free of charge up to ${CONFIG.freeCancelDays} days before.</p><p>If you would rather talk it through first, reply with a good time and I'll call you.</p>`, { url: resume, label: 'Return to my plan' }));
      await setFlag(env, 'leads', l.id, 'a1');
    } else if (f.a1 && !f.a2 && t - l.updated_at > 86400000 && l.source !== 'enquiry') {
      const code = `COMPLETE-${rand(5)}`;
      await env.DB.prepare('UPDATE leads SET promo_code=?, promo_expires=? WHERE id=?').bind(code, t + 72 * 3600000, l.id).run();
      await send(env, l.email, 'Your dates are still open', layout(env, `Still thinking it over, ${esc((l.name || '').split(' ')[0] || 'there')}?`,
        `<p>Summer dates go first, because we only run a few stays at a time. If anything about the plan isn't right (dates, the house, who is coming), tell me and I'll rework it. If you'd like it held while you decide, this code takes 5% off for the next 72 hours: <b>${code}</b></p>`, { url: `${resume.replace('#book', '')}&promo=${code}#book`, label: 'Return to my plan' }));
      await setFlag(env, 'leads', l.id, 'a2');
    } else if (t - l.updated_at > 7 * 86400000) {
      await env.DB.prepare("UPDATE leads SET stage='lost' WHERE id=?").bind(l.id).run();
    }
  }
  // 3. confirmed-booking lifecycle
  const bookings = (await env.DB.prepare("SELECT * FROM bookings WHERE status='confirmed'").all()).results;
  for (const b of bookings) {
    const f = parseJSON(b.flags, {}), days = daysBetween(today, b.start_date), owed = b.total - b.paid, link = `${base}/manage?ref=${b.ref}&t=${b.token}`;
    const first = esc(b.name.split(' ')[0]);
    if (owed > 0 && days <= 21 && days > CONFIG.balanceDueDays && !f.r21) {
      await send(env, b.email, `Balance due ${addDays(b.start_date, -CONFIG.balanceDueDays)}: ${b.ref}`, layout(env, `Three weeks to go, ${first}.`, `<p>Your balance of <b>${eur(owed)}</b> is due by ${addDays(b.start_date, -CONFIG.balanceDueDays)}. Paying takes one click:</p>${bookingTable(b)}`, { url: link, label: `Pay ${eur(owed)}` }));
      await setFlag(env, 'bookings', b.id, 'r21');
    }
    if (owed > 0 && days <= CONFIG.balanceDueDays && !f.r14) {
      await send(env, b.email, `Action needed: balance for ${b.ref}`, layout(env, 'Your balance is now due', `<p>To keep the boat, the house and the crew held for you, please settle <b>${eur(owed)}</b> today.</p>`, { url: link, label: `Pay ${eur(owed)}` }));
      await notifyOwner(env, `Balance overdue ${b.ref}: ${eur(owed)}`, `<p>${esc(b.name)} · ${esc(b.phone)}. Trip in ${days} days.</p>`);
      await setFlag(env, 'bookings', b.id, 'r14');
    }
    if (days <= 7 && days > 2 && !f.prep) {
      await send(env, b.email, `One week to go: let's plan your ${EXPERIENCES[b.experience].name.toLowerCase()}`, layout(env, `One week to go, ${first}.`,
        `<p>Send me anything I should know before you land: flight numbers, allergies, fin sizes, logbook, and whether anyone is celebrating. You can still add a photographer or extra spa time from your booking page.</p>`, { url: link, label: 'Add finishing touches' }));
      await setFlag(env, 'bookings', b.id, 'prep');
    }
    if (days <= 2 && days >= 0 && !f.pre) {
      await send(env, b.email, `See you ${days === 0 ? 'today' : days === 1 ? 'tomorrow' : 'in two days'}: ${b.ref}`, layout(env, 'Almost time.',
        `<p>Meeting point: <b>${CONFIG.harbour}</b> I'll meet you at arrivals myself, and message you the evening before with the plan for your first day and the sea forecast.</p><p>Bring: swimwear, sunscreen (reef-safe), a towel and your certification card. Everything else is on board.</p>`, { url: link, label: 'Booking details' }));
      await setFlag(env, 'bookings', b.id, 'pre');
    }
    if (daysBetween(b.end_date || b.start_date, today) >= 1) {
      await env.DB.prepare("UPDATE bookings SET status='completed', updated_at=? WHERE id=?").bind(t, b.id).run();
      await send(env, b.email, 'Thank you', layout(env, `Grazzi, ${first}.`,
        `<p>Thank you for coming. I hope the sea was kind to you. If you'd like to come back, tell me the month and I'll hold the same house and crew for you.</p><p>If you have a minute, a few lines about the trip would mean a lot. Just reply to this email.</p>`, { url: `${base}/?promo=RETURN10#book`, label: 'Plan another stay' }));
    }
  }
  await log(env, 'cron', null, { expired: expired.length, leads: leads.length, bookings: bookings.length });
}

// ---------------- admin ----------------
function authed(env, req) {
  const h = req.headers.get('authorization') || '';
  return env.ADMIN_TOKEN && h === `Bearer ${env.ADMIN_TOKEN}`;
}

async function adminOverview(env) {
  const bookings = (await env.DB.prepare("SELECT * FROM bookings WHERE status!='expired' ORDER BY start_date DESC LIMIT 500").all()).results;
  const leads = (await env.DB.prepare('SELECT id,email,name,phone,stage,source,message,value,state,created_at,updated_at,booking_ref FROM leads ORDER BY updated_at DESC LIMIT 500').all()).results;
  const blackouts = (await env.DB.prepare('SELECT rowid id,* FROM blackouts WHERE date >= ? ORDER BY date').bind(todayISO()).all()).results;
  const events = (await env.DB.prepare('SELECT * FROM events ORDER BY id DESC LIMIT 60').all()).results;
  const live = bookings.filter((b) => ['confirmed', 'completed'].includes(b.status));
  const today = todayISO();
  const kpi = {
    booked: live.reduce((s, b) => s + b.total, 0) / 100,
    collected: live.reduce((s, b) => s + b.paid, 0) / 100,
    outstanding: live.filter((b) => b.status === 'confirmed').reduce((s, b) => s + b.total - b.paid, 0) / 100,
    upcoming: live.filter((b) => b.status === 'confirmed' && b.start_date >= today).length,
    refundsDue: bookings.filter((b) => b.refund_due > 0).reduce((s, b) => s + b.refund_due, 0) / 100,
    pipeline: leads.filter((l) => ['new', 'quoted', 'checkout'].includes(l.stage)).reduce((s, l) => s + (l.value || 0), 0) / 100,
    conversion: leads.length ? Math.round((leads.filter((l) => l.stage === 'won').length / leads.length) * 100) : 0,
  };
  return { kpi, bookings: bookings.map((b) => ({ ...b, summary: summarise(stateOf(b)), token: undefined, manage: `/manage?ref=${b.ref}&t=${b.token}` })), leads, blackouts, events, demo: !myposEnabled(env), email: Boolean(env.RESEND_API_KEY) };
}

async function adminAction(env, body) {
  switch (body.action) {
    case 'blackout': await env.DB.prepare('INSERT INTO blackouts (date,slot,reason) VALUES (?,?,?)').bind(clean(body.date, 10), body.slot || null, clean(body.reason, 200)).run(); break;
    case 'unblackout': await env.DB.prepare('DELETE FROM blackouts WHERE rowid=?').bind(body.id).run(); break;
    case 'refunded': await env.DB.prepare("UPDATE bookings SET paid=paid-refund_due, refund_due=0 WHERE ref=?").bind(body.ref).run(); break;
    case 'markpaid': {
      const b = await env.DB.prepare('SELECT * FROM bookings WHERE ref=?').bind(body.ref).first();
      const orderId = await createPayment(env, b, 'manual', b.total - b.paid);
      await finalizePayment(env, orderId, 'manual');
      break;
    }
    case 'cancel': {
      const b = await env.DB.prepare('SELECT * FROM bookings WHERE ref=?').bind(body.ref).first();
      await env.DB.batch([env.DB.prepare("UPDATE bookings SET status='cancelled', refund_due=? WHERE id=?").bind(body.refund ? b.paid : 0, b.id), env.DB.prepare('DELETE FROM slots WHERE booking_id=?').bind(b.id)]);
      break;
    }
    case 'lead': await env.DB.prepare('UPDATE leads SET stage=? WHERE id=?').bind(clean(body.stage, 20), body.id).run(); break;
    case 'cron': await runPipeline(env); break;
    default: return bad('Unknown action');
  }
  await log(env, 'admin.' + body.action, body.ref || body.date || body.id, {});
  return json({ ok: true });
}

function csv(rows) {
  if (!rows.length) return '';
  const keys = Object.keys(rows[0]).filter((k) => k !== 'token');
  return [keys.join(','), ...rows.map((r) => keys.map((k) => `"${String(r[k] ?? '').replace(/"/g, '""')}"`).join(','))].join('\n');
}

// ---------------- router ----------------
async function api(req, env, ctx) {
  const url = new URL(req.url), p = url.pathname, m = req.method;
  const body = m === 'POST' && (req.headers.get('content-type') || '').includes('json') ? await req.json().catch(() => ({})) : {};

  if (p === '/api/availability') {
    const from = /^\d{4}-\d{2}-\d{2}$/.test(url.searchParams.get('from')) ? url.searchParams.get('from') : todayISO();
    const days = Math.min(400, Math.max(1, parseInt(url.searchParams.get('days')) || 42));
    return json({ today: todayISO(), dates: await availability(env, from, days) }, 200, { 'cache-control': 'public, max-age=30' });
  }
  if (p === '/api/quote' && m === 'POST') {
    const pct = await promoPct(env, body.promo);
    const q = quote(sanitizeState(body.state), { promoPct: pct });
    return json({ ...q, promoValid: Boolean(pct) });
  }
  if (p === '/api/lead' && m === 'POST') {
    const email = clean(body.email, 200).toLowerCase();
    if (!emailOk(email)) return bad('Invalid email');
    const state = body.state ? sanitizeState(body.state) : null;
    const id = await upsertLead(env, { email, name: clean(body.name, 120), phone: clean(body.phone, 40), state, value: state ? cents(quote(state).total || 0) : undefined });
    return json({ id });
  }
  if (p.startsWith('/api/resume/')) {
    const l = await env.DB.prepare('SELECT state,name,email,phone FROM leads WHERE id=?').bind(p.split('/').pop()).first();
    return l ? json({ state: parseJSON(l.state, null), name: l.name, email: l.email, phone: l.phone }) : bad('Not found', 404);
  }
  if (p === '/api/enquiry' && m === 'POST') {
    if (body.website) return json({ ok: true });
    const email = clean(body.email, 200).toLowerCase();
    if (!emailOk(email) || clean(body.message).length < 5) return bad('Please add your email and a short message');
    await upsertLead(env, { email, name: clean(body.name, 120), phone: clean(body.phone, 40), source: 'enquiry', message: clean(body.message, 3000) });
    await notifyOwner(env, `Enquiry from ${esc(clean(body.name, 120))}`, `<p>${esc(email)} · ${esc(body.phone)}</p><p>${esc(body.message)}</p>`);
    await send(env, email, 'Your message reached me', layout(env, 'Thank you. I have your message.', `<p>I read every enquiry myself and will reply today, usually within a few hours. In the meantime you can check live availability and prices on our site.</p>`, { url: `${site(env, req)}/#book`, label: 'See availability' }));
    return json({ ok: true });
  }
  if (p === '/api/book' && m === 'POST') return createBooking(env, req, body);

  if (p.startsWith('/api/pay/')) {
    const orderId = p.split('/').pop();
    const pay = await env.DB.prepare('SELECT * FROM payments WHERE order_id=?').bind(orderId).first();
    if (!pay) return bad('Payment not found', 404);
    const b = await env.DB.prepare('SELECT * FROM bookings WHERE id=?').bind(pay.booking_id).first();
    const ret = `${site(env, req)}/api/mypos/return?ref=${b.ref}&t=${b.token}`;
    if (pay.status === 'paid') return Response.redirect(ret, 303);
    if (!myposEnabled(env)) { // demo mode: instant success so the full flow can be tested end-to-end
      await finalizePayment(env, orderId, 'demo', req);
      return Response.redirect(`${ret}&demo=1`, 303);
    }
    const params = await purchaseParams(env, {
      orderId, amount: pay.amount, booking: b, description: `${b.ref} ${EXPERIENCES[b.experience].name} ${b.start_date} (${pay.kind})`,
      okUrl: ret, cancelUrl: `${ret}&cancelled=1`, notifyUrl: `${site(env, req)}/api/mypos/notify`,
    });
    return new Response(autoPostPage(env.MYPOS_URL, params, 'Secure payment'), { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });
  }
  if (p === '/api/mypos/notify' && m === 'POST') {
    const fd = await req.formData();
    const entries = [...fd.entries()].map(([k, v]) => [k, String(v)]);
    const get = (k) => entries.find(([x]) => x === k)?.[1];
    if (!(await verify(env, entries))) { await log(env, 'mypos.badsig', get('OrderID'), {}); return new Response('INVALID SIGNATURE', { status: 400 }); }
    if (get('IPCmethod') === 'IPCPurchaseNotify') {
      const pay = await env.DB.prepare('SELECT amount FROM payments WHERE order_id=?').bind(get('OrderID')).first();
      if (pay && Math.round(parseFloat(get('Amount')) * 100) === pay.amount) await finalizePayment(env, get('OrderID'), get('IPC_Trnref'), req);
      else await log(env, 'mypos.mismatch', get('OrderID'), { amount: get('Amount') });
    } else await log(env, 'mypos.' + get('IPCmethod'), get('OrderID'), {});
    return new Response('OK');
  }
  if (p === '/api/mypos/return') {
    const q = new URLSearchParams({ ref: url.searchParams.get('ref') || '', t: url.searchParams.get('t') || '' });
    if (url.searchParams.get('cancelled')) q.set('cancelled', '1'); else q.set('paid', '1');
    return Response.redirect(`${site(env, req)}/manage?${q}`, 303);
  }
  if (p === '/api/booking') { const b = await getBooking(env, url); return b ? json(publicBooking(b)) : bad('Booking not found. Check the link in your email.', 404); }
  if (p === '/api/booking/action' && m === 'POST') return bookingAction(env, req, body);
  if (p === '/api/booking/ics') {
    const b = await getBooking(env, url);
    return b ? new Response(ics(b), { headers: { 'content-type': 'text/calendar', 'content-disposition': `attachment; filename="${b.ref}.ics"` } }) : bad('Not found', 404);
  }

  if (p.startsWith('/api/admin/')) {
    if (!authed(env, req)) return bad('Unauthorised', 401);
    if (p === '/api/admin/overview') return json(await adminOverview(env));
    if (p === '/api/admin/action' && m === 'POST') return adminAction(env, body);
    if (p === '/api/admin/export') {
      const t = url.searchParams.get('t') === 'leads' ? 'leads' : 'bookings';
      const rows = (await env.DB.prepare(`SELECT * FROM ${t} ORDER BY created_at DESC`).all()).results;
      return new Response(csv(rows), { headers: { 'content-type': 'text/csv', 'content-disposition': `attachment; filename="${t}.csv"` } });
    }
  }
  return bad('Not found', 404);
}

export default {
  async fetch(req, env, ctx) {
    try { return await api(req, env, ctx); }
    catch (e) { console.error(e); return bad('Something went wrong. Please try again or message us on WhatsApp.', 500); }
  },
  async scheduled(event, env, ctx) { ctx.waitUntil(runPipeline(env)); },
};
