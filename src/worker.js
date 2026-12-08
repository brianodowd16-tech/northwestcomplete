import { CONFIG, quote, fmt, span } from '../public/pricing.js';

const now = () => Date.now();
const json = (d, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { 'content-type': 'application/json' } });
const rid = (n = 8) => [...crypto.getRandomValues(new Uint8Array(n))].map((b) => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[b % 32]).join('');
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const ACTIVE = ['reserved', 'deposit_paid', 'paid_in_full', 'completed'];

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    try {
      const r = await route(req, env, ctx, url);
      if (r) return r;
    } catch (e) {
      console.error(e);
      return json({ error: e.message || 'Server error' }, e.status || 500);
    }
    return env.ASSETS.fetch(req);
  },
  async scheduled(_ev, env, ctx) { ctx.waitUntil(automations(env)); },
};

function bad(msg, status = 400) { const e = new Error(msg); e.status = status; throw e; }

async function route(req, env, ctx, url) {
  const p = url.pathname, m = req.method;
  if (p === '/api/availability' && m === 'GET') return json({ booked: await bookedDates(env) });
  if (p === '/api/quote' && m === 'POST') return json(quote(await req.json()) || bad('Invalid package'));
  if (p === '/api/lead' && m === 'POST') return json(await saveLead(env, ctx, await req.json()));
  if (p === '/api/book' && m === 'POST') return json(await book(env, ctx, await req.json(), url));
  if (p === '/api/booking' && m === 'GET') return json(publicBooking(await getBooking(env, url)));
  if (p === '/api/pay' && m === 'POST') return json(await startPayment(env, await getBooking(env, url), url.searchParams.get('kind'), url, url.searchParams.get('method')));
  if (p === '/api/mypos/notify' && m === 'POST') return myposNotify(env, ctx, req);
  if (p === '/api/mypos/return') {
    const b = url.searchParams;
    return Response.redirect(`${url.origin}/booking?id=${b.get('id')}&k=${b.get('k')}&r=${b.get('r')}`, 303);
  }
  if (p.startsWith('/api/admin/')) {
    const tok = (req.headers.get('authorization') || '').replace('Bearer ', '');
    if (!env.ADMIN_TOKEN || tok !== env.ADMIN_TOKEN) bad('Unauthorized', 401);
    if (p === '/api/admin/bookings' && m === 'GET') {
      const { results } = await env.DB.prepare('SELECT * FROM bookings ORDER BY created_at DESC LIMIT 2000').all();
      return json({ bookings: results, config: CONFIG });
    }
    if (p === '/api/admin/booking' && m === 'PATCH') {
      const d = await req.json();
      const allowed = ['stage', 'admin_notes', 'paid', 'event_date', 'total', 'deposit'];
      const sets = Object.keys(d).filter((k) => allowed.includes(k));
      if (!sets.length) bad('Nothing to update');
      await env.DB.prepare(`UPDATE bookings SET ${sets.map((k) => k + '=?').join(',')}, updated_at=? WHERE id=?`).bind(...sets.map((k) => d[k]), now(), d.id).run();
      await log(env, d.id, 'admin_update', JSON.stringify(d));
      return json({ ok: true });
    }
    if (p === '/api/admin/events' && m === 'GET') {
      const { results } = await env.DB.prepare('SELECT * FROM events WHERE booking_id=? ORDER BY id DESC').bind(url.searchParams.get('id')).all();
      return json({ events: results });
    }
  }
  return null;
}

async function log(env, id, type, detail = '') {
  await env.DB.prepare('INSERT INTO events (booking_id,type,detail,created_at) VALUES (?,?,?,?)').bind(id, type, detail, now()).run();
}

async function bookedDates(env) {
  const { results } = await env.DB.prepare(
    `SELECT event_date d, addons o FROM bookings WHERE event_date IS NOT NULL AND (stage IN ('deposit_paid','paid_in_full','completed') OR (stage='reserved' AND hold_until>?))`
  ).bind(now()).all();
  const count = {};
  for (const r of results) for (const d of span(r.d, opts(r.o).days)) count[d] = (count[d] || 0) + 1;
  return Object.keys(count).filter((d) => count[d] >= CONFIG.dailyCapacity);
}

const opts = (o) => { try { const v = JSON.parse(o || '{}'); return Array.isArray(v) ? {} : v; } catch { return {}; } };

function validEmail(e) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e || ''); }

async function saveLead(env, ctx, d) {
  if (!validEmail(d.email)) bad('Valid email required');
  const q = d.packageId ? quote(d) : null;
  const ex = await env.DB.prepare(`SELECT id FROM bookings WHERE email=? AND stage='lead' ORDER BY created_at DESC LIMIT 1`).bind(d.email).first();
  const t = now();
  if (ex) {
    await env.DB.prepare('UPDATE bookings SET name=coalesce(?,name), phone=coalesce(?,phone), event_date=coalesce(?,event_date), package_id=coalesce(?,package_id), guests=coalesce(?,guests), addons=coalesce(?,addons), total=?, deposit=?, updated_at=? WHERE id=?')
      .bind(d.name || null, d.phone || null, d.date || null, q?.packageId || null, q?.guests || null, q ? JSON.stringify({ days: q.days, privacy: q.privacy, pay: q.pay }) : null, q?.total || 0, q?.deposit || 0, t, ex.id).run();
    if (d.source === 'consultation') ctx.waitUntil(notifyConsult(env, ex.id, d));
    return { id: ex.id };
  }
  const id = 'CW-' + rid(6);
  await env.DB.prepare('INSERT INTO bookings (id,access_key,stage,name,email,phone,event_date,package_id,guests,addons,total,deposit,source,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
    .bind(id, rid(16), 'lead', d.name || null, d.email, d.phone || null, d.date || null, q?.packageId || null, q?.guests || null, q ? JSON.stringify({ days: q.days, privacy: q.privacy, pay: q.pay }) : '{}', q?.total || 0, q?.deposit || 0, d.source || 'web', t, t).run();
  await log(env, id, 'lead_captured', d.source || '');
  if (d.source === 'consultation') ctx.waitUntil(notifyConsult(env, id, d));
  return { id };
}

async function notifyConsult(env, id, d) {
  await env.DB.prepare(`UPDATE bookings SET notes=?, source='consultation', phone=coalesce(?,phone) WHERE id=?`).bind((d.notes || '').slice(0, 4000), d.phone || null, id).run();
  await log(env, id, 'consultation_requested');
  await Promise.all([
    mail(env, env.OWNER_EMAIL, `☎ Private consultation requested: ${d.name || d.email} (${id})`, `<p>${esc(d.name)} · ${esc(d.email)} · ${esc(d.phone)} · ${esc(d.country)}</p><p>Dates: ${esc(d.date)} · ${esc(d.packageId)} · ${esc(d.guests)} guests · ${esc((d.addons || []).join(', '))}</p><p>${esc(d.notes)}</p><p>Call within 2 hours.</p>`),
    mail(env, d.email, 'Your private consultation', `<p>Dear ${esc(d.name || 'guest')},</p><p>Thank you. Brían will call you within two hours. Everything you tell us stays confidential, and we are happy to sign an NDA first.</p>`),
  ]);
}

async function book(env, ctx, d, url) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.date || '')) bad('Choose a date');
  d.email = validEmail(d.email) ? d.email : ''; d.name = String(d.name || '').slice(0, 120);
  if (new Date(d.date) < new Date(Date.now() + CONFIG.leadDays * 864e5)) bad(`Please choose dates at least ${CONFIG.leadDays} days ahead`);
  const q = quote(d);
  if (!q) bad('Choose a package');
  const taken = await bookedDates(env);
  if (span(d.date, q.days).some((x) => taken.includes(x))) bad('Sorry, those dates were just taken. Please choose others.', 409);
  const t = now();
  const lead = d.email ? await env.DB.prepare(`SELECT id, access_key FROM bookings WHERE email=? AND stage='lead' ORDER BY created_at DESC LIMIT 1`).bind(d.email).first() : null;
  const id = lead?.id || 'CW-' + rid(6), key = lead?.access_key || rid(16);
  const vals = [d.name, d.email, d.phone || '', d.country || '', (d.notes || '').slice(0, 4000), d.date, q.packageId, q.guests, JSON.stringify({ days: q.days, privacy: q.privacy, pay: q.pay }), q.total, q.deposit, t + 72 * 3600e3, t];
  if (lead) await env.DB.prepare(`UPDATE bookings SET stage='reserved', name=?, email=?, phone=?, country=?, notes=?, event_date=?, package_id=?, guests=?, addons=?, total=?, deposit=?, hold_until=?, updated_at=? WHERE id=?`).bind(...vals, id).run();
  else await env.DB.prepare(`INSERT INTO bookings (stage,name,email,phone,country,notes,event_date,package_id,guests,addons,total,deposit,hold_until,updated_at,id,access_key,created_at,source) VALUES ('reserved',?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).bind(...vals, id, key, t, 'web').run();
  await log(env, id, 'reserved', `${d.date} ${q.packageId} ${fmt(q.total)}`);
  const b = await env.DB.prepare('SELECT * FROM bookings WHERE id=?').bind(id).first();
  ctx.waitUntil(Promise.all([
    mail(env, b.email, `Your dates are held from ${longDate(b.event_date)} (${b.id})`, emailReserved(env, b)),
    mail(env, env.OWNER_EMAIL, `💍 New booking ${b.id}: ${b.name}, ${b.event_date}, ${fmt(b.total)}`, `<p>${esc(b.name)} (${esc(b.email)}, ${esc(b.phone)}) reserved ${b.event_date}, ${b.package_id}, ${b.guests} guests, ${fmt(b.total)}.</p><p>Notes: ${esc(b.notes)}</p>`),
  ]));
  const pay = myposReady(env) && b.deposit <= CONFIG.wireAbove ? await startPayment(env, b, 'deposit', url) : null;
  return { id, k: key, pay };
}

async function getBooking(env, url) {
  const b = await env.DB.prepare('SELECT * FROM bookings WHERE id=? AND access_key=?').bind(url.searchParams.get('id'), url.searchParams.get('k')).first();
  if (!b) bad('Booking not found', 404);
  return b;
}

function publicBooking(b) {
  const q = quote({ date: b.event_date, packageId: b.package_id, guests: b.guests, ...opts(b.addons) });
  const due = new Date(new Date(b.event_date).getTime() - CONFIG.balanceDueDays * 864e5).toISOString().slice(0, 10);
  return { id: b.id, stage: b.stage, name: b.name, email: b.email, event_date: b.event_date, guests: b.guests, package_id: b.package_id,
    total: b.total, deposit: b.deposit, paid: b.paid, balance: b.total - b.paid, balance_due: due, lines: q?.lines || [], hold_until: b.hold_until };
}

// ───── myPOS Checkout (IPC v1.4) ─────
function myposReady(env) { return !!(env.MYPOS_SID && env.MYPOS_WALLET && env.MYPOS_PRIVATE_KEY); }
const pemToBuf = (pem) => Uint8Array.from(atob(pem.replace(/-----[^-]+-----|\s|\\n/g, '')), (c) => c.charCodeAt(0));
const b64 = (s) => btoa(unescape(encodeURIComponent(s)));
const bufB64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const ALG = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' };

async function startPayment(env, b, kind, url, method) {
  if (!['deposit', 'balance'].includes(kind)) bad('Invalid payment type');
  const due = kind === 'deposit' ? Math.max(0, b.deposit - b.paid) : b.total - b.paid;
  if (due <= 0) bad('Nothing to pay');
  if (method === 'wire' || !myposReady(env)) return { manual: true, amount: due, bank: env.BANK_DETAILS };
  const orderId = `${b.id}-${kind[0].toUpperCase()}-${rid(4)}`;
  await env.DB.prepare('INSERT INTO payments (order_id,booking_id,kind,amount,status,created_at) VALUES (?,?,?,?,?,?)').bind(orderId, b.id, kind, due, 'pending', now()).run();
  const ret = (r) => `${url.origin}/api/mypos/return?id=${b.id}&k=${b.access_key}&r=${r}`;
  const [first, ...rest] = (b.name || '').split(' ');
  const amt = due.toFixed(2);
  const f = [
    ['IPCmethod', 'IPCPurchase'], ['IPCVersion', '1.4'], ['IPCLanguage', 'EN'], ['SID', env.MYPOS_SID], ['WalletNumber', env.MYPOS_WALLET],
    ['Amount', amt], ['Currency', 'EUR'], ['OrderID', orderId], ['URL_OK', ret('ok')], ['URL_Cancel', ret('cancel')],
    ['URL_Notify', `${url.origin}/api/mypos/notify`], ['CardTokenRequest', '0'], ['KeyIndex', env.MYPOS_KEY_INDEX || '1'],
    ['PaymentParametersRequired', '3'], ['customeremail', b.email], ['customerfirstnames', first || ''], ['customerfamilyname', rest.join(' ')],
    ['Note', `${b.id} ${kind}`], ['CartItems', '1'], ['Article_1', `Wedding ${kind} – ${b.id}`], ['Quantity_1', '1'], ['Price_1', amt], ['Amount_1', amt], ['Currency_1', 'EUR'],
  ];
  const key = await crypto.subtle.importKey('pkcs8', pemToBuf(env.MYPOS_PRIVATE_KEY), ALG, false, ['sign']);
  const sig = await crypto.subtle.sign(ALG, key, new TextEncoder().encode(b64(f.map((x) => x[1]).join('-'))));
  f.push(['Signature', bufB64(sig)]);
  return { action: env.MYPOS_ENV === 'live' ? 'https://www.mypos.com/vmp/checkout' : 'https://www.mypos.com/vmp/checkout-test', fields: f };
}

async function myposNotify(env, ctx, req) {
  const form = await req.formData();
  const entries = [...form.entries()];
  const sig = form.get('Signature');
  const data = entries.filter(([k]) => k !== 'Signature').map(([, v]) => v).join('-');
  if (!env.MYPOS_PUBLIC_KEY) return new Response('Not configured', { status: 500 });
  const pub = await crypto.subtle.importKey('spki', pemToBuf(env.MYPOS_PUBLIC_KEY), ALG, false, ['verify']);
  const ok = await crypto.subtle.verify(ALG, pub, pemToBuf(sig || ''), new TextEncoder().encode(b64(data)));
  if (!ok) return new Response('Bad signature', { status: 400 });
  const orderId = form.get('OrderID');
  const pay = await env.DB.prepare('SELECT * FROM payments WHERE order_id=?').bind(orderId).first();
  if (form.get('IPCmethod') === 'IPCPurchaseNotify' && pay && pay.status !== 'paid') {
    const amount = Math.round(parseFloat(form.get('Amount')));
    await env.DB.prepare(`UPDATE payments SET status='paid', raw=? WHERE order_id=?`).bind(JSON.stringify(Object.fromEntries(entries)), orderId).run();
    const b = await env.DB.prepare('SELECT * FROM bookings WHERE id=?').bind(pay.booking_id).first();
    const paid = b.paid + amount;
    const stage = paid >= b.total ? 'paid_in_full' : 'deposit_paid';
    await env.DB.prepare('UPDATE bookings SET paid=?, stage=?, hold_until=NULL, updated_at=? WHERE id=?').bind(paid, stage, now(), b.id).run();
    await log(env, b.id, 'payment', `${pay.kind} ${fmt(amount)} via myPOS ${orderId}`);
    const nb = { ...b, paid, stage };
    ctx.waitUntil(Promise.all([
      mail(env, b.email, stage === 'paid_in_full' ? `Paid in full — see you in Malta! (${b.id})` : `Confirmed! Your wedding date is secured (${b.id})`, emailPaid(env, nb, amount)),
      mail(env, env.OWNER_EMAIL, `💶 Payment ${fmt(amount)} — ${b.id} ${b.name}`, `<p>${pay.kind} received. Stage: ${stage}.</p>`),
    ]));
  }
  return new Response('OK');
}

// ───── Email (Resend) ─────
async function mail(env, to, subject, html) {
  if (!env.RESEND_API_KEY || !to) { console.log('[mail skipped]', to, subject); return; }
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST', headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, 'content-type': 'application/json' },
    body: JSON.stringify({ from: env.FROM_EMAIL, to, subject, html: shell(html), reply_to: env.OWNER_EMAIL }),
  });
  if (!r.ok) console.error('mail failed', await r.text());
}
const shell = (body) => `<div style="font-family:Georgia,serif;max-width:560px;margin:auto;color:#13283a;line-height:1.6"><h2 style="font-weight:400;letter-spacing:.08em;color:#0b2233">Complete Weddings</h2>${body}<p style="color:#7a8a96;font-size:13px;margin-top:32px">Complete Weddings · Malta · Reply to this email to reach Brían.</p></div>`;
const longDate = (d) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const link = (env, b) => `${env.SITE_URL}/booking?id=${b.id}&k=${b.access_key}`;
const btn = (href, t) => `<p><a href="${href}" style="background:#0b2233;color:#fff;padding:12px 22px;border-radius:999px;text-decoration:none;display:inline-block">${t}</a></p>`;
const emailReserved = (env, b) => `<p>Dear ${esc(b.name)},</p><p>We’re holding your three days from <b>${longDate(b.event_date)}</b> for 72 hours. Brían will call you within two hours. To secure the dates, pay the ${fmt(b.deposit)} deposit by wire or card from your booking page.</p>${btn(link(env, b), 'View booking & pay deposit')}<p>Total: ${fmt(b.total)} · Reference ${b.id}</p>`;
const emailPaid = (env, b, amount) => `<p>Dear ${esc(b.name)},</p><p>We’ve received ${fmt(amount)}. ${b.stage === 'paid_in_full' ? 'You are paid in full.' : `Your date is officially yours. The remaining ${fmt(b.total - b.paid)} is due ${CONFIG.balanceDueDays} days before the wedding.`}</p><p>Brían will be in touch within a day to start planning with you.</p>${btn(link(env, b), 'Open your booking')}`;

// ───── Automations (cron every 15 min) ─────
async function automations(env) {
  const t = now();
  const all = (sql, ...a) => env.DB.prepare(sql).bind(...a).all().then((r) => r.results);
  const mark = (b, k) => { const f = JSON.parse(b.followups || '{}'); f[k] = t; return env.DB.prepare('UPDATE bookings SET followups=? WHERE id=?').bind(JSON.stringify(f), b.id).run(); };
  const done = (b, k) => JSON.parse(b.followups || '{}')[k];

  // 1. Release expired holds back to lead stage
  for (const b of await all(`SELECT * FROM bookings WHERE stage='reserved' AND hold_until<? AND paid=0`, t)) {
    await env.DB.prepare(`UPDATE bookings SET stage='lead', hold_until=NULL, updated_at=? WHERE id=?`).bind(t, b.id).run();
    await log(env, b.id, 'hold_expired');
    await mail(env, b.email, 'Your date hold has expired', `<p>Dear ${esc(b.name)}, the hold on ${longDate(b.event_date)} has lapsed. If it’s still free you can re-book in two minutes:</p>${btn(link(env, b), 'Re-secure my date')}`);
  }
  // 2. Hold reminder 24h before expiry
  for (const b of await all(`SELECT * FROM bookings WHERE stage='reserved' AND hold_until BETWEEN ? AND ?`, t, t + 24 * 3600e3)) {
    if (done(b, 'hold_reminder')) continue;
    await mail(env, b.email, `Last day to secure ${longDate(b.event_date)}`, `<p>Your hold expires in less than 24 hours.</p>${btn(link(env, b), `Pay ${fmt(b.deposit)} deposit`)}`);
    await mark(b, 'hold_reminder');
  }
  // 3. Abandoned-quote nurture: day 1 and day 4
  for (const b of await all(`SELECT * FROM bookings WHERE stage='lead' AND email IS NOT NULL AND created_at<?`, t - 24 * 3600e3)) {
    const age = (t - b.created_at) / 864e5;
    const key = age > 4 ? 'nurture2' : 'nurture1';
    if (done(b, key) || (key === 'nurture2' && !done(b, 'nurture1'))) continue;
    if (age > 30) continue;
    await mail(env, b.email, key === 'nurture1' ? 'Your Malta wedding price is saved' : 'Shall we hold your date?',
      `<p>Hi ${esc(b.name || 'there')},</p><p>${key === 'nurture1' ? `Your quote${b.total ? ` of ${fmt(b.total)}` : ''} is saved. We only take one wedding at a time, and you can hold your dates free for 72 hours.` : 'Any questions about the yachts, flights, activities or guest travel? Reply to this email and Brían will answer.'}</p>${btn(`${env.SITE_URL}/#book`, 'Continue my booking')}`);
    await mark(b, key);
  }
  // 4. Balance reminders (14 days before due and on due date)
  for (const b of await all(`SELECT * FROM bookings WHERE stage='deposit_paid'`)) {
    const due = new Date(b.event_date).getTime() - CONFIG.balanceDueDays * 864e5;
    const key = t >= due ? 'balance_due' : t >= due - 14 * 864e5 ? 'balance_soon' : null;
    if (!key || done(b, key)) continue;
    await mail(env, b.email, key === 'balance_due' ? 'Your final balance is due' : 'Balance due in 2 weeks', `<p>Your remaining balance of ${fmt(b.total - b.paid)} is due ${new Date(due).toISOString().slice(0, 10)}.</p>${btn(link(env, b), 'Pay balance securely')}`);
    await mark(b, key);
  }
  // 5. Mark completed + review/referral request 3 days after
  for (const b of await all(`SELECT * FROM bookings WHERE stage IN ('deposit_paid','paid_in_full') AND event_date<?`, new Date(t - 3 * 864e5).toISOString().slice(0, 10))) {
    await env.DB.prepare(`UPDATE bookings SET stage='completed', updated_at=? WHERE id=?`).bind(t, b.id).run();
    await mail(env, b.email, 'Congratulations from all of us', `<p>Thank you for letting us look after your wedding. If you have a moment, we would love a few lines about how it went. And if friends are planning a wedding, ask them to mention ${b.id}.</p>`);
  }
}
