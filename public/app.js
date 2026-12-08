import { CONFIG, quote, fmt } from './pricing.js';
import { postForm } from './app-pay.js';
const $ = (s) => document.querySelector(s);
const esc = (v) => String(v ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const saved = JSON.parse(localStorage.getItem('cw') || '{}');
const S = Object.assign({ step: 0, date: '', packageId: 'riviera', guests: 40, addons: [], name: '', email: '', phone: '', country: '', notes: '', month: null }, saved, { busy: false });
let booked = new Set();
const save = () => localStorage.setItem('cw', JSON.stringify({ ...S, busy: false }));
const STEPS = ['Date', 'Package', 'Guests', 'Experiences', 'Details'];
const MIN = new Date(Date.now() + 30 * 864e5);

$('#yr').textContent = new Date().getFullYear();
$('#wa').href = `https://wa.me/${CONFIG.whatsapp}?text=${encodeURIComponent('Hi! I’d like to ask about a wedding in Malta.')}`;
addEventListener('scroll', () => $('#nav').classList.toggle('solid', scrollY > 60), { passive: true });

// packages section
$('#pkgs').innerHTML = CONFIG.packages.map((p) => `<div class="pkg ${p.featured ? 'featured' : ''}">${p.featured ? '<span class="badge">MOST LOVED</span>' : ''}
<h3>${p.name}</h3><p class="tag">${p.tag}</p><div class="price">from ${fmt(p.base * Math.min(...CONFIG.season))} <small>· ${p.guestsIncluded} guests incl.</small></div>
<ul>${p.includes.map((i) => `<li>${i}</li>`).join('')}</ul><button class="btn ${p.featured ? 'gold' : 'ghost'}" data-pick="${p.id}">Choose ${p.name}</button></div>`).join('');
document.querySelectorAll('[data-pick]').forEach((b) => b.onclick = () => { pickPkg(b.dataset.pick); S.step = S.date ? 2 : 0; render(); $('#book').scrollIntoView(); });

function pickPkg(id) { S.packageId = id; const p = CONFIG.packages.find((x) => x.id === id); S.guests = Math.min(Math.max(S.guests, 2), p.maxGuests); }

fetch('/api/availability').then((r) => r.json()).then((d) => { booked = new Set(d.booked || []); render(); }).catch(() => {});

const iso = (d) => d.toISOString().slice(0, 10);
function month(y, m) {
  const first = new Date(Date.UTC(y, m, 1)), days = new Date(Date.UTC(y, m + 1, 0)).getUTCDate(), off = (first.getUTCDay() + 6) % 7;
  let h = `<div class="cal"><b>${first.toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })}</b><div class="d">${['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((x) => `<span>${x}</span>`).join('')}${'<i></i>'.repeat(off)}`;
  for (let i = 1; i <= days; i++) {
    const d = iso(new Date(Date.UTC(y, m, i))), dis = d < iso(MIN) || booked.has(d);
    h += `<button data-d="${d}" ${dis ? 'disabled' : ''} class="${d === S.date ? 'sel' : ''} ${CONFIG.season[m] >= 1.15 ? 'peak' : ''}" aria-label="${d}${dis ? ' unavailable' : ''}">${i}</button>`;
  }
  return h + '</div></div>';
}

function render() {
  const w = $('#wizard'), p = CONFIG.packages.find((x) => x.id === S.packageId);
  let body = '';
  if (S.step === 0) {
    if (S.month == null) { const b = S.date ? new Date(S.date) : MIN; S.month = b.getUTCFullYear() * 12 + b.getUTCMonth(); }
    const y = Math.floor(S.month / 12), m = S.month % 12;
    body = `<h3>When is the big day?</h3><div class="cal-h"><button data-mv="-1" aria-label="Previous">‹</button><span class="muted">${S.date ? 'Selected: <b>' + new Date(S.date + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) + '</b>' : 'Tap an available date'}</span><button data-mv="1" aria-label="Next">›</button></div>
    <div class="cals">${month(y, m)}${month(Math.floor((S.month + 1) / 12), (S.month + 1) % 12)}</div><p class="legend">● Peak season · crossed-out dates are taken · winter weddings save up to 15%</p>`;
  } else if (S.step === 1) {
    body = `<h3>Choose your package</h3><div class="opts">${CONFIG.packages.map((x) => `<button class="opt ${x.id === S.packageId ? 'on' : ''}" data-pkg="${x.id}"><span class="chk">✓</span><span><b>${x.name}</b><small>${x.tag} · up to ${x.maxGuests} guests</small></span><span class="pr">${fmt(quote({ date: S.date, packageId: x.id, guests: x.guestsIncluded }).total)}</span></button>`).join('')}</div>`;
  } else if (S.step === 2) {
    body = `<h3>How many guests?</h3><div class="guests"><button data-g="-5">−</button><output>${S.guests}</output><button data-g="5">+</button></div>
    <input type="range" id="gr" min="2" max="${p.maxGuests}" value="${S.guests}"><p class="muted">${p.guestsIncluded} guests included in ${p.name}. Additional guests ${fmt(p.perGuest)} each. Max ${p.maxGuests}.</p>`;
  } else if (S.step === 3) {
    body = `<h3>Add your adventures</h3><div class="opts">${CONFIG.addons.map((a) => `<button class="opt ${S.addons.includes(a.id) ? 'on' : ''}" data-ad="${a.id}"><span class="chk">✓</span><span class="ic">${a.icon}</span><span><b>${a.name}</b><small>${a.desc}</small></span><span class="pr">${a.unit === 'perGuest' ? fmt(a.price) + '<small>/guest</small>' : fmt(a.price)}</span></button>`).join('')}</div>`;
  } else {
    body = `<h3>Where should we send your booking?</h3><form id="f" novalidate>
    <div class="row2"><div class="field"><label for="name">Your names</label><input id="name" name="name" autocomplete="name" placeholder="Anna & James" value="${esc(S.name)}" required></div>
    <div class="field"><label for="email">Email</label><input id="email" name="email" type="email" autocomplete="email" value="${esc(S.email)}" required></div></div>
    <div class="row2"><div class="field"><label for="phone">Phone / WhatsApp</label><input id="phone" name="phone" type="tel" autocomplete="tel" value="${esc(S.phone)}"></div>
    <div class="field"><label for="country">Country</label><input id="country" name="country" autocomplete="country-name" value="${esc(S.country)}"></div></div>
    <div class="field"><label for="notes">Anything we should know? <span class="muted">(optional)</span></label><textarea id="notes" name="notes" rows="3" placeholder="Vision, dietary needs, must-haves…">${esc(S.notes)}</textarea></div>
    <p class="muted">Reserving is free. Your date is held for 72 hours; pay the 30% deposit to secure it.</p></form>`;
  }
  const can = [!!S.date, !!S.packageId, true, true, S.name.length > 1 && /\S+@\S+\.\S+/.test(S.email)][S.step];
  w.innerHTML = `<div class="progress">${STEPS.map((_, i) => `<div class="${i <= S.step ? 'on' : ''}"></div>`).join('')}</div>
  <span class="stepname">Step ${S.step + 1} of 5 · ${STEPS[S.step]}</span><div class="fade">${body}</div><div class="err" id="err"></div>
  <div class="nav-btns">${S.step ? '<button class="btn ghost" data-nav="-1">← Back</button>' : '<span></span>'}
  ${S.step < 4 ? `<button class="btn" data-nav="1" ${can ? '' : 'disabled'}>Continue →</button>` : `<button class="btn gold" id="go" ${can && !S.busy ? '' : 'disabled'}>${S.busy ? 'Reserving…' : 'Reserve my date free →'}</button>`}</div>`;
  bind(); summary(); save();
}

function summary() {
  const q = quote(S);
  $('#summary').innerHTML = `<h4>Your wedding</h4><div class="sl"><span>📅 Date</span><b>${S.date ? new Date(S.date + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '—'}</b></div>
  <div class="sl"><span>👥 Guests</span><b>${q.guests}</b></div>${q.lines.map((l) => `<div class="sl"><span>${l.label}</span><span>${fmt(l.amount)}</span></div>`).join('')}
  ${q.seasonMultiplier !== 1 ? `<div class="sl muted"><span>${q.seasonMultiplier > 1 ? 'Peak-season rate applied' : 'Off-season saving applied'}</span></div>` : ''}
  <div class="total"><span>Total</span><span>${fmt(q.total)}</span></div><div class="dep"><span>Deposit to secure (30%)</span><b>${fmt(q.deposit)}</b></div>
  <p class="muted" style="margin-top:12px">All-inclusive · VAT included · No payment to reserve</p>`;
}

function bind() {
  const w = $('#wizard');
  w.querySelectorAll('[data-mv]').forEach((b) => b.onclick = () => { S.month = Math.max(MIN.getUTCFullYear() * 12 + MIN.getUTCMonth(), S.month + +b.dataset.mv); render(); });
  w.querySelectorAll('[data-d]').forEach((b) => b.onclick = () => { S.date = b.dataset.d; S.step = 1; render(); });
  w.querySelectorAll('[data-pkg]').forEach((b) => b.onclick = () => { pickPkg(b.dataset.pkg); S.step = 2; render(); });
  w.querySelectorAll('[data-g]').forEach((b) => b.onclick = () => { const p = CONFIG.packages.find((x) => x.id === S.packageId); S.guests = Math.min(p.maxGuests, Math.max(2, S.guests + +b.dataset.g)); render(); });
  const gr = $('#gr'); if (gr) gr.oninput = () => { S.guests = +gr.value; w.querySelector('output').textContent = S.guests; summary(); save(); };
  w.querySelectorAll('[data-ad]').forEach((b) => b.onclick = () => { const id = b.dataset.ad; S.addons = S.addons.includes(id) ? S.addons.filter((x) => x !== id) : [...S.addons, id]; render(); });
  w.querySelectorAll('[data-nav]').forEach((b) => b.onclick = () => { S.step += +b.dataset.nav; render(); });
  const f = $('#f');
  if (f) {
    f.oninput = (e) => { S[e.target.name] = e.target.value; const btn = $('#go'); btn.disabled = !(S.name.length > 1 && /\S+@\S+\.\S+/.test(S.email)); save(); };
    $('#email').onblur = () => { if (/\S+@\S+\.\S+/.test(S.email)) fetch('/api/lead', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(S) }).catch(() => {}); };
    $('#go').onclick = submit;
  }
}

async function submit() {
  S.busy = true; render();
  try {
    const r = await fetch('/api/book', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(S) });
    const d = await r.json().catch(() => null);
    if (!d) return demoDone();
    if (!r.ok) throw new Error(d.error || 'Something went wrong');
    localStorage.removeItem('cw');
    if (d.pay?.action) return postForm(d.pay);
    location.href = `/booking?id=${d.id}&k=${d.k}&new=1`;
  } catch (e) {
    if (e instanceof TypeError) return demoDone();
    S.busy = false; render(); $('#err').textContent = e.message;
    if (/taken/.test(e.message)) { booked.add(S.date); S.date = ''; }
  }
}

function demoDone() {
  const q = quote(S);
  $('#wizard').innerHTML = `<div class="fade"><span class="stage">Date on hold · preview</span><h3 style="margin-top:14px">Thank you, ${esc(S.name)}!</h3>
  <p>In the live site your date is now held for 72 hours, a confirmation email is sent, and you're taken to your personal booking page to pay the <b>${fmt(q.deposit)}</b> deposit securely via myPOS.</p>
  <button class="btn ghost" onclick="localStorage.removeItem('cw');location.reload()">Start again</button></div>`;
}

render();
