// Preview-only layer. Stands in for the Worker API, the myPOS page, the guest booking page
// and the owner dashboard, so the whole automated journey runs inside one static page.
// Bookings persist in this browser (localStorage) and block their own dates.
const PV = (() => {
  const KEY = 'ch_preview_db_v2';
  const blank = () => ({ bookings: [], emails: [], leads: [] });
  let db = blank();
  try { const raw = localStorage.getItem(KEY); if (raw) { const j = JSON.parse(raw); if (j && Array.isArray(j.bookings)) db = Object.assign(blank(), j); } } catch {}
  const persist = () => { try { localStorage.setItem(KEY, JSON.stringify(db)); } catch {} };
  const now = () => Date.now();
  const e = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const dt = (d, o = { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-GB', { ...o, timeZone: 'UTC' });
  const ref = () => 'CH-' + Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[b % 32]).join('');

  // expire unpaid holds after the hold window
  db.bookings.forEach((b) => { if (b.status === 'hold' && now() - b.created > CONFIG.holdMinutes * 60000) b.status = 'expired'; });
  persist();

  // Seeded "other guests" so the calendar looks like a real season
  const BASE = {}; { let s = 4242; const r = () => (s = (s * 16807) % 2147483647) / 2147483647; let busyRun = 0;
    for (let i = 0; i < 420; i++) { const d = addDays(todayISO(), i); if (busyRun <= 0 && r() < 0.05) busyRun = 4 + Math.floor(r() * 6); const used = busyRun-- > 0 ? 1 : 0; BASE[d] = { am: CONFIG.vessels - used, pm: CONFIG.vessels - used }; } }
  const activeB = (b) => b.status === 'confirmed' || (b.status === 'hold' && now() - b.created < CONFIG.holdMinutes * 60000);
  function freeMap(exclude) {
    const m = JSON.parse(JSON.stringify(BASE));
    db.bookings.filter((b) => activeB(b) && b.ref !== exclude).forEach((b) => occupiedSlots(b.state).forEach(([d, s]) => { if (m[d]) m[d][s] = Math.max(0, m[d][s] - 1); }));
    return m;
  }
  const fits = (state, exclude) => { const m = freeMap(exclude); return occupiedSlots(state).every(([d, s]) => m[d] && m[d][s] > 0); };

  // The automated emails the live system sends, with when they go out
  function scheduleEmails(b) {
    const q = quote(b.state); const end = q.endDate;
    const items = [
      [todayISO(), b.details.email, `Confirmed: ${EXPERIENCES[b.state.experience].name}, ${dt(b.state.date)} (${b.ref})`],
      [todayISO(), 'Brían', `New booking ${b.ref}: ${fmtEUR(b.total)}`],
    ];
    if (b.total > b.paid) items.push([addDays(b.state.date, -21), b.details.email, `Balance due ${dt(addDays(b.state.date, -14), { day: 'numeric', month: 'short' })}: payment link`], [addDays(b.state.date, -14), b.details.email, 'Balance reminder, if still unpaid']);
    items.push([addDays(b.state.date, -7), b.details.email, 'One week to go: flights, allergies, finishing touches'], [addDays(b.state.date, -2), b.details.email, 'Arrival details and the first day’s plan'], [addDays(end, 1), b.details.email, 'Thank you, and an invitation to return']);
    items.forEach(([at, to, subject]) => db.emails.push({ at, to, subject, ref: b.ref }));
  }

  // ---- API stand-in ----
  const realFetch = window.fetch.bind(window);
  window.fetch = async (url, opt = {}) => {
    let u; try { u = new URL(url, 'https://complete.holiday'); } catch { return realFetch(url, opt); }
    if (!u.pathname.startsWith('/api/')) return realFetch(url, opt);
    let body = {}; try { body = opt.body ? JSON.parse(opt.body) : {}; } catch {}
    const ok = (j, st = 200) => new Response(JSON.stringify(j), { status: st, headers: { 'content-type': 'application/json' } });
    await new Promise((r) => setTimeout(r, 160));
    if (u.pathname === '/api/availability') return ok({ today: todayISO(), dates: freeMap() });
    if (u.pathname === '/api/quote') { const pct = ({ WELCOME10: 10 })[String(body.promo || '').toUpperCase()] || 0; return ok({ ...quote(body.state, { promoPct: pct }), promoValid: !!pct }); }
    if (u.pathname === '/api/lead') { const em = String(body.email || '').toLowerCase(); if (em && !db.leads.some((l) => l.email === em)) { db.leads.push({ email: em, name: body.name || '', at: now() }); persist(); } return ok({ id: 'preview' }); }
    if (u.pathname === '/api/book') {
      const st = body.state || {}, d = body.details || {}, q = quote(st, {});
      if (q.errors.length) return ok({ error: q.errors[0] }, 400);
      if (String(d.name || '').trim().length < 2 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(d.email || '').trim()) || String(d.phone || '').replace(/\D/g, '').length < 7) return ok({ error: 'Please check your name, email and phone number' }, 400);
      if (st.focus === 'scuba' && !d.cert) return ok({ error: 'Please choose your dive certification' }, 400);
      if (!fits(st)) return ok({ error: 'Those dates were just taken. Please choose another date.' }, 409);
      const b = { ref: ref(), status: 'hold', state: JSON.parse(JSON.stringify(st)), details: { name: String(d.name).trim().slice(0, 120), email: String(d.email).trim().slice(0, 200), phone: String(d.phone).trim().slice(0, 40), cert: d.cert || '' }, total: q.total, deposit: q.deposit, paid: 0, refund: 0, moves: 0, created: now() };
      db.bookings.push(b); persist();
      return ok({ ref: b.ref, token: 'preview', payUrl: '#' });
    }
    return ok({ error: 'Not available in the preview' }, 404);
  };

  // ---- sheets (dialogs) ----
  const host = document.createElement('div'); host.id = 'pv'; document.body.appendChild(host);
  let lastFocus = null;
  function open(html, label) {
    lastFocus = document.activeElement;
    host.innerHTML = `<div class="pv-back" data-pv-close></div><div class="pv-sheet" role="dialog" aria-modal="true" aria-label="${e(label)}"><button class="pv-x" data-pv-close aria-label="Close">×</button><div class="pv-body">${html}</div></div>`;
    host.hidden = false; document.documentElement.style.overflow = 'hidden';
    setTimeout(() => (host.querySelector('.pv-body [autofocus], .pv-body button, .pv-x') || host).focus(), 30);
  }
  function close() { host.hidden = true; host.innerHTML = ''; document.documentElement.style.overflow = ''; try { lastFocus && lastFocus.focus(); } catch {} }
  host.hidden = true;
  document.addEventListener('keydown', (ev) => {
    if (host.hidden) return;
    if (ev.key === 'Escape' && !host.querySelector('[data-busy]')) close();
    if (ev.key === 'Tab') { const f = [...host.querySelectorAll('button:not([disabled]), input, a[href], select')]; if (!f.length) return; const a = f[0], z = f[f.length - 1]; if (ev.shiftKey && document.activeElement === a) { z.focus(); ev.preventDefault(); } else if (!ev.shiftKey && document.activeElement === z) { a.focus(); ev.preventDefault(); } }
  });
  host.addEventListener('click', (ev) => { if (ev.target.closest('[data-pv-close]') && !host.querySelector('[data-busy]')) close(); });

  const find = (r) => db.bookings.find((b) => b.ref === r);

  // Simulated myPOS hosted page. No card fields: this is a preview.
  function pay(b, kind, amount, onPaid) {
    open(`<p class="pv-k">Secure payment</p><h3>${fmtEUR(amount)}</h3>
      <p class="pv-sub">${e(EXPERIENCES[b.state.experience].name)}, ${e(dt(b.state.date))}. ${kind === 'deposit' ? (amount < b.total ? '30% deposit.' : 'Paid in full.') : kind === 'balance' ? 'Balance.' : 'Extras.'}</p>
      <div class="pv-note">On the live site this is myPOS’s secure card page. In this preview no card details are asked for and nothing is charged.</div>
      <div class="pv-row"><button class="btn btn-gold" id="pvApprove">Approve test payment</button><button class="btn btn-line" id="pvDecline">Simulate a declined card</button></div><p class="pv-msg" id="pvMsg" role="alert"></p>`, 'Payment');
    host.querySelector('#pvDecline').onclick = () => { host.querySelector('#pvMsg').textContent = 'The card was declined and nothing was charged. Your dates are still held; try again.'; };
    host.querySelector('#pvApprove').onclick = (ev) => {
      const btn = ev.currentTarget; btn.disabled = true; btn.textContent = 'Processing…'; btn.setAttribute('data-busy', '');
      setTimeout(() => { b.paid += amount; onPaid(); persist(); manage(b.ref, kind === 'deposit' ? 'Booked. Your confirmation email is on its way.' : 'Payment received. A receipt is on its way.'); }, 1100);
    };
  }

  function startPay(j) {
    const b = find(j.ref); if (!b) return;
    pay(b, 'deposit', b.deposit, () => {
      b.status = 'confirmed'; scheduleEmails(b);
      try { localStorage.removeItem('ch_state'); } catch {}
      S.date = ''; busy = false; step = 0; render(); loadAvail();
    });
    busy = false; render();
  }

  // Guest booking page
  function manage(r, banner) {
    const b = find(r); if (!b) return mine();
    const q = quote(b.state), days = daysBetween(todayISO(), b.state.date), x = EXPERIENCES[b.state.experience];
    const owed = b.total - b.paid;
    const canMove = b.status === 'confirmed' && days >= CONFIG.rescheduleDays && b.moves < 2;
    const canAdd = b.status === 'confirmed' && days >= 2;
    const canCancel = (b.status === 'confirmed' || b.status === 'hold') && days > 0;
    const refundable = b.status === 'confirmed' && days >= CONFIG.freeCancelDays;
    const extras = ADDONS.filter((a) => !a.group && !(b.state.addons || []).includes(a.id) && !(a.not || []).includes(b.state.experience));
    const statusTxt = { confirmed: 'Confirmed', hold: 'Awaiting payment', cancelled: 'Cancelled', expired: 'Hold expired' }[b.status];
    open(`${banner ? `<div class="pv-ok" role="status">${e(banner)}</div>` : ''}
      <p class="pv-k">${statusTxt} · ${e(b.ref)}</p><h3>${e(x.name)}</h3>
      <p class="pv-sub">${e(dt(b.state.date))} to ${e(dt(q.endDate))}, ${b.state.nights} night${b.state.nights > 1 ? 's' : ''}, ${b.state.guests} guests</p>
      <dl class="pv-dl"><dt>Total</dt><dd>${fmtEUR(b.total)}</dd><dt>Paid</dt><dd>${fmtEUR(b.paid)}</dd>${owed > 0 && b.status !== 'cancelled' ? `<dt>Balance</dt><dd>${fmtEUR(owed)}, due ${e(dt(addDays(b.state.date, -14), { day: 'numeric', month: 'short' }))}</dd>` : ''}${b.refund ? `<dt>Refund</dt><dd>${fmtEUR(b.refund)} on its way</dd>` : ''}${(b.state.addons || []).length ? `<dt>Your choices</dt><dd>${b.state.addons.map((id) => e(ADDONS.find((a) => a.id === id)?.name)).join(', ')}</dd>` : ''}</dl>
      <div class="pv-row">${owed > 0 && (b.status === 'confirmed' || b.status === 'hold') ? `<button class="btn btn-gold" data-a="pay">Pay ${fmtEUR(owed)}</button>` : ''}${b.status === 'confirmed' ? '<button class="btn btn-line" data-a="cal">Copy calendar details</button>' : ''}</div>
      ${canAdd && extras.length ? `<h4>Add to your trip</h4><div class="pv-ex">${extras.map((a) => `<label class="opt"><input type="checkbox" value="${a.id}"><span class="price">${fmtEUR(quote({ ...b.state, addons: [a.id] }).lines.find((l) => l.addon === a.id)?.amount || a.price)}</span><b>${e(a.name)}</b><small>${e(a.desc)}</small></label>`).join('')}</div><div class="pv-row"><button class="btn btn-dark" data-a="add" disabled>Add extras</button></div>` : ''}
      ${canMove ? `<h4>Move your dates</h4><p class="pv-sub">Free until 7 days before arrival, if the new dates are open.</p><div class="pv-row"><label class="field" style="margin:0"><span>New arrival date</span><input type="date" id="pvDate" min="${addDays(todayISO(), CONFIG.leadDaysEscape)}" value="${b.state.date}"></label><button class="btn btn-line" data-a="move">Move booking</button></div>` : ''}
      ${canCancel ? `<h4>Cancel</h4><p class="pv-sub">${b.status === 'hold' ? 'Releases the held dates. Nothing has been charged.' : refundable ? `More than 30 days out, so the ${fmtEUR(b.paid)} paid is refunded in full.` : 'Inside 30 days, so payments are non-refundable. Moving your dates is free until 7 days before.'}</p><div class="pv-row" id="pvCancelRow"><button class="btn btn-line pv-danger" data-a="cancel">Cancel booking</button></div>` : ''}
      <p class="pv-msg" id="pvMsg" role="alert"></p>
      <p class="pv-foot"><button class="linkbtn" data-a="all">All bookings in this browser</button></p>`, 'Your booking');
    const msg = (t) => { const m = host.querySelector('#pvMsg'); if (m) m.textContent = t; };
    const exBox = host.querySelector('.pv-ex');
    const extraDelta = () => { const ids = [...host.querySelectorAll('.pv-ex input:checked')].map((i) => i.value); return { ids, delta: ids.length ? quote({ ...b.state, addons: [...(b.state.addons || []), ...ids] }).subtotal - quote(b.state).subtotal : 0 }; };
    if (exBox) exBox.addEventListener('change', () => { const { delta } = extraDelta(); const btn = host.querySelector('[data-a=add]'); btn.disabled = !delta; btn.textContent = delta ? `Add extras, ${fmtEUR(delta)}` : 'Add extras'; });
    host.querySelector('.pv-body').addEventListener('click', async (ev) => {
      const a = ev.target.closest('[data-a]')?.dataset.a; if (!a) return;
      if (a === 'pay') pay(b, b.status === 'hold' ? 'deposit' : 'balance', b.status === 'hold' ? b.deposit : owed, () => { if (b.status === 'hold') { b.status = 'confirmed'; scheduleEmails(b); } });
      if (a === 'all') mine();
      if (a === 'add') { const { ids, delta } = extraDelta(); if (!delta) return; pay(b, 'extras', delta, () => { b.state.addons = [...(b.state.addons || []), ...ids]; b.total += delta; db.emails.push({ at: todayISO(), to: b.details.email, subject: `Receipt: extras added to ${b.ref}`, ref: b.ref }); }); }
      if (a === 'move') {
        const nd = host.querySelector('#pvDate').value;
        if (!/^\d{4}-\d{2}-\d{2}$/.test(nd)) return msg('Please choose a date.');
        if (nd === b.state.date) return msg('That is your current arrival date.');
        const ns = { ...b.state, date: nd }, nq = quote(ns);
        if (nq.errors.length) return msg(nq.errors[0]);
        if (!fits(ns, b.ref)) return msg('Those dates are taken. Please try another arrival day.');
        b.state = ns; b.total = Math.max(nq.total, b.paid); b.moves++; db.emails = db.emails.filter((m) => m.ref !== b.ref || m.at <= todayISO()); scheduleEmails(b); db.emails.push({ at: todayISO(), to: b.details.email, subject: `New dates confirmed: ${dt(nd)}`, ref: b.ref }); persist(); loadAvail(); manage(b.ref, `Moved to ${dt(nd)}. Confirmation sent.`);
      }
      if (a === 'cancel') { host.querySelector('#pvCancelRow').innerHTML = '<button class="btn btn-dark pv-danger" data-a="cancel2">Yes, cancel it</button><button class="btn btn-line" data-a="keep">Keep my booking</button>'; host.querySelector('[data-a=keep]').focus(); }
      if (a === 'keep') manage(b.ref);
      if (a === 'cancel2') { b.refund = refundable ? b.paid : 0; b.status = 'cancelled'; db.emails = db.emails.filter((m) => m.ref !== b.ref || m.at <= todayISO()); db.emails.push({ at: todayISO(), to: b.details.email, subject: `Cancelled: ${b.ref}${b.refund ? `, refund of ${fmtEUR(b.refund)}` : ''}`, ref: b.ref }); persist(); loadAvail(); manage(b.ref, b.refund ? `Cancelled. ${fmtEUR(b.refund)} is being refunded to your card.` : 'Cancelled.'); }
      if (a === 'cal') {
        const txt = `complete. ${x.name}\n${dt(b.state.date)} to ${dt(q.endDate)}\nBooking ${b.ref}\n${CONFIG.harbour}`;
        try { await navigator.clipboard.writeText(txt); msg('Calendar details copied.'); }
        catch { msg(''); const t = document.createElement('textarea'); t.className = 'pv-copy'; t.value = txt; t.readOnly = true; ev.target.closest('.pv-row').after(t); t.select(); }
      }
    });
  }

  function mine() {
    const list = db.bookings.filter((b) => b.status !== 'expired').slice().reverse();
    open(`<p class="pv-k">Your booking</p><h3>${list.length ? 'Bookings in this browser' : 'No bookings yet'}</h3>
      ${list.length ? `<div class="pv-list">${list.map((b) => `<button class="pv-item" data-ref="${e(b.ref)}"><b>${e(EXPERIENCES[b.state.experience].name)}</b><span>${e(dt(b.state.date))}, ${b.state.nights} night${b.state.nights > 1 ? 's' : ''} · ${e(b.ref)} · ${b.status === 'hold' ? 'awaiting payment' : e(b.status)}</span></button>`).join('')}</div>` : '<p class="pv-sub">Once you book, your booking page lives here. On the live site, guests open it from the link in their confirmation email.</p><div class="pv-row"><button class="btn btn-gold" data-pv-close data-go-book>Price your trip</button></div>'}`, 'Your booking');
    host.querySelectorAll('[data-ref]').forEach((el) => (el.onclick = () => manage(el.dataset.ref)));
    const gb = host.querySelector('[data-go-book]'); if (gb) gb.addEventListener('click', () => setTimeout(() => document.getElementById('book').scrollIntoView({ behavior: 'smooth' }), 50));
  }

  function owner() {
    const live = db.bookings.filter((b) => b.status === 'confirmed');
    const sum = (f) => fmtEUR(live.reduce((s, b) => s + f(b), 0));
    const emails = db.emails.slice().sort((a, b) => a.at.localeCompare(b.at));
    const today = todayISO();
    open(`<p class="pv-k">Owner view</p><h3>What the automation has done</h3>
      <div class="pv-kpi"><div><small>Booked</small><b>${sum((b) => b.total)}</b></div><div><small>Collected</small><b>${sum((b) => b.paid)}</b></div><div><small>Still due</small><b>${sum((b) => b.total - b.paid)}</b></div><div><small>Refunds due</small><b>${fmtEUR(db.bookings.reduce((s, b) => s + (b.refund || 0), 0))}</b></div></div>
      <h4>Bookings</h4>${db.bookings.length ? `<div class="pv-scroll"><table class="pv-t"><thead><tr><th>Ref</th><th>Guest</th><th>Trip</th><th>Arrives</th><th>Status</th><th class="r">Total</th><th class="r">Paid</th></tr></thead><tbody>${db.bookings.slice().reverse().map((b) => `<tr><td>${e(b.ref)}</td><td>${e(b.details.name)}</td><td>${e(EXPERIENCES[b.state.experience].short)}</td><td>${e(dt(b.state.date, { day: 'numeric', month: 'short', year: 'numeric' }))}</td><td>${e(b.status)}</td><td class="r">${fmtEUR(b.total)}</td><td class="r">${fmtEUR(b.paid)}</td></tr>`).join('')}</tbody></table></div>` : '<p class="pv-sub">No bookings yet. Make one on the page and it appears here.</p>'}
      <h4>Emails</h4>${emails.length ? `<ul class="pv-mail">${emails.map((m) => `<li><span>${m.at <= today ? 'Sent' : 'Scheduled'} ${e(dt(m.at, { day: 'numeric', month: 'short' }))}</span><span>${e(m.to)}</span><span>${e(m.subject)}</span></li>`).join('')}</ul>` : '<p class="pv-sub">Confirmations, balance reminders, pre-arrival and thank-you emails are listed here once someone books.</p>'}
      ${db.leads.length ? `<h4>People who started but have not booked</h4><p class="pv-sub">${db.leads.filter((l) => !db.bookings.some((b) => b.details.email.toLowerCase() === l.email && b.status === 'confirmed')).length} in the follow-up sequence: a saved-plan email after an hour, then a time-limited offer after a day.</p>` : ''}
      <div class="pv-row" id="pvReset"><button class="btn btn-line" data-r="1">Reset preview data</button></div>`, 'Owner view');
    host.querySelector('#pvReset').addEventListener('click', (ev) => {
      if (ev.target.dataset.r === '1') { ev.currentTarget.innerHTML = '<button class="btn btn-dark" data-r="2">Yes, clear everything</button><button class="btn btn-line" data-r="0">Keep it</button>'; return; }
      if (ev.target.dataset.r === '2') { db = blank(); persist(); loadAvail(); owner(); }
      if (ev.target.dataset.r === '0') owner();
    });
  }

  function terms() {
    open(`<p class="pv-k">Booking terms</p><h3>The short version</h3>
      <p><b>Payment.</b> A 30% deposit confirms the booking. The balance is due 14 days before arrival. Bookings made inside 14 days are paid in full.</p>
      <p><b>Cancellation.</b> Cancel at least 30 days before arrival for a full refund. Inside 30 days, payments are non-refundable, but dates can be moved online until 7 days before, if the new dates are open.</p>
      <p><b>Weather and safety.</b> The skipper decides each morning. A lost sea day is moved or replaced ashore.</p>
      <p><b>Diving.</b> Scuba needs a recognised certification and a medical declaration. Spearfishing follows Maltese law and is never done on scuba.</p>`, 'Booking terms');
  }

  document.addEventListener('click', (ev) => {
    const t = ev.target.closest('[data-open]'); if (!t) return;
    ev.preventDefault(); ({ mine, owner, terms })[t.dataset.open]?.();
  });
  return { startPay };
})();
