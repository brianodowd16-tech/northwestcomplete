import { mountConsultant } from './consultant.js';
import { CONFIG, EXPERIENCES, FOCUS, VESSELS, OCCASIONS, EXTRAS, ADDONS, offers, quote, addDays, todayISO, daysBetween, fmtEUR, occupiedSlots } from './catalog.js';

const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const store = { get: (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } }, set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} } };
const toast = (m) => { const t = $('#toast'); t.textContent = m; t.classList.add('show'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 3200); };
const short = (n) => (n >= 1000 ? `€${(n / 1000).toFixed(n >= 10000 ? 0 : 1).replace('.0', '')}k` : `€${n}`);
const nice = (d, o = { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-GB', { ...o, timeZone: 'UTC' });
const FIRST = Object.keys(EXPERIENCES)[1];
const emailRe = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

let S = Object.assign({ experience: FIRST, focus: 'mixed', date: '', slot: 'am', nights: 2, guests: 6, addons: [] }, store.get('ch_state', {}));
if (!EXPERIENCES[S.experience]) S.experience = FIRST;
if (!FOCUS[S.focus]) S.focus = 'mixed';
S.addons = (Array.isArray(S.addons) ? S.addons : []).filter((id) => ADDONS.some((a) => a.id === id));
let D = Object.assign({ name: '', email: '', phone: '', cert: '', notes: '' }, store.get('ch_details', {}));
let step = 0, promo = { code: '', pct: 0 }, leadId = store.get('ch_lead', null), avail = {}, month = null, busy = false;
const save = () => { store.set('ch_state', S); store.set('ch_details', D); };

// ---------- static content ----------
$('#yr').textContent = new Date().getFullYear();
$('#fromPrice').textContent = fmtEUR(Math.round(Math.min(...Object.values(EXPERIENCES).map((x) => x.perPersonNight)) * 0.85));

const rng = (seed) => () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
{ const r = rng(19); $('#school').innerHTML = Array.from({ length: 26 }, () => { const x = 640 + r() * 520, y = 520 + r() * 170, k = 0.6 + r() * 0.9; return `<use href="#fish" x="${x.toFixed(0)}" y="${y.toFixed(0)}" width="${(30 * k).toFixed(0)}" height="${(12 * k).toFixed(0)}"/>`; }).join(''); }

// One small illustration per stay, in the hero's dusk palette
const sky = (id) => `<defs><linearGradient id="k${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0d2a50"/><stop offset=".85" stop-color="#2d5583"/><stop offset="1" stop-color="#d7a96c"/></linearGradient></defs><rect width="400" height="140" fill="url(#k${id})"/><rect y="140" width="400" height="80" fill="#0f3a66"/><path d="M0 140h400" stroke="#dcbd8a" stroke-opacity=".5"/>`;
const ART = {
  harbour: `<svg viewBox="0 0 400 220" preserveAspectRatio="xMidYMid slice" aria-hidden="true">${sky('a')}<circle cx="300" cy="128" r="16" fill="#f3d9a8"/>
    <path d="M0 140V96h40v-10h30v10h40V82l14-12 14 12v14h50v44z" fill="#071a33"/><path d="M118 70v-22l6-8 6 8v22" fill="#071a33"/><circle cx="124" cy="58" r="9" fill="#071a33"/>
    <g fill="#dcbd8a" opacity=".7"><rect x="20" y="106" width="4" height="6"/><rect x="52" y="104" width="4" height="6"/><rect x="150" y="110" width="4" height="6"/><rect x="170" y="110" width="4" height="6"/></g>
    <path d="M230 150c20 6 90 6 110 0l8-10H226z" fill="#071a33"/><path d="M256 140l8-10h44l10 10z" fill="#0b2545"/><path d="M0 170h400M40 190h300" stroke="#dcbd8a" stroke-opacity=".18"/></svg>`,
  gozo: `<svg viewBox="0 0 400 220" preserveAspectRatio="xMidYMid slice" aria-hidden="true">${sky('b')}<circle cx="90" cy="126" r="18" fill="#f3d9a8"/>
    <path d="M0 140c40-30 90-44 150-40s110 20 150 10 70-20 100-14v44z" fill="#0b2545"/><path d="M0 140c60-18 120-22 190-14s140 4 210 0v14z" fill="#071a33"/>
    <path d="M220 112h64v28h-64zM228 112l14-14h28l14 14" fill="#122f55"/><rect x="236" y="120" width="8" height="10" fill="#dcbd8a" opacity=".8"/><rect x="262" y="120" width="8" height="10" fill="#dcbd8a" opacity=".8"/>
    <rect x="296" y="132" width="40" height="5" fill="#5aa6c7" opacity=".8"/><path d="M0 170h400M60 192h280" stroke="#dcbd8a" stroke-opacity=".18"/></svg>`,
  villa: `<svg viewBox="0 0 400 220" preserveAspectRatio="xMidYMid slice" aria-hidden="true">${sky('c')}<circle cx="200" cy="130" r="22" fill="#f3d9a8"/>
    <path d="M90 156c50 12 190 12 230 0l18-22H76z" fill="#071a33"/><path d="M120 134l20-20h120l30 20z" fill="#0b2545"/><path d="M150 114l12-12h80l12 12z" fill="#122f55"/>
    <g fill="#dcbd8a" opacity=".75"><rect x="150" y="120" width="14" height="5"/><rect x="172" y="120" width="14" height="5"/><rect x="194" y="120" width="14" height="5"/><rect x="216" y="120" width="14" height="5"/></g>
    <path d="M204 102V76M204 80l26 22" stroke="#071a33" stroke-width="2" fill="none"/><path d="M0 176h400M50 196h300" stroke="#dcbd8a" stroke-opacity=".18"/></svg>`,
};
$('#xcards').innerHTML = Object.values(EXPERIENCES).map((x) => `
  <article class="pkg"><div class="art">${ART[x.id]}</div><div class="body">
    <div class="meta">${x.nightsLabel}, ${x.minGuests} to ${x.maxGuests} guests</div>
    <h3>${x.name}</h3><p style="color:var(--mute);font-size:16px">${x.blurb}</p>
    <div class="price"><b>${fmtEUR(Math.round(x.perPersonNight * 0.85))}</b>per person a night, all in</div>
    <div class="stay">${x.stay}</div>
    <ul>${x.includes.slice(0, 4).map((t) => `<li>${t}</li>`).join('')}</ul>
    <a class="btn ${x.id === FIRST ? 'btn-dark' : 'btn-line'}" href="#book" data-pick="${x.id}">Plan this trip</a></div></article>`).join('');

// nav + mobile bar
const nav = $('#nav'), mbar = $('#mbar');
addEventListener('scroll', () => { nav.classList.toggle('solid', scrollY > 40); const inView = (el) => { const r = el.getBoundingClientRect(); return r.top < innerHeight && r.bottom > 0; }; mbar.classList.toggle('show', scrollY > innerHeight * 0.8 && !inView($('#book')) && !inView($('#consult'))); }, { passive: true });
document.addEventListener('click', (e) => {
  const a = e.target.closest('[data-pick]'); if (!a) return;
  S.experience = a.dataset.pick; S.date = ''; month = null; fix(); goto(0, false);
});

// ---------- booking: stay, dates, details ----------
const STEPS = ['1. The trip', '2. Dates', '3. Your details'];
function fix() {
  const x = EXPERIENCES[S.experience];
  S.guests = Math.max(x.minGuests, Math.min(x.maxGuests, S.guests));
  S.nights = Math.max(x.minNights, Math.min(x.maxNights, S.nights || x.minNights));
  S.addons = S.addons.filter((id) => { const a = ADDONS.find((z) => z.id === id); return a && !(a.not || []).includes(x.id) && !(a.group === 'vessel' && (a.included || []).includes(x.id)); });
}
const has = (id) => S.addons.includes(id);
const setGroup = (grp, id) => { S.addons = S.addons.filter((a) => ADDONS.find((z) => z.id === a)?.group !== grp); if (id) S.addons.push(id); };
const SIGNATURE = ['fbo', 'chef', 'security', 'photo'];
const valid = (i) => [() => !!EXPERIENCES[S.experience], () => S.date && dateOk(S.date) === true, () => D.name.trim().length > 1 && emailRe.test(D.email) && D.phone.replace(/\D/g, '').length >= 7 && (S.focus !== 'scuba' || D.cert)][i]();
function goto(i, scroll = true) {
  for (let k = 0; k < i; k++) if (!valid(k)) { i = k; break; }
  step = i; render(); if (scroll) $('#book').scrollIntoView({ behavior: 'smooth' }); save();
}
const free = (d) => avail[d] || { am: 0, pm: 0 };
function dateOk(d) {
  if (daysBetween(todayISO(), d) < CONFIG.leadDaysEscape) return 'Too soon';
  if (!avail[d]) return 'Loading';
  return occupiedSlots({ ...S, date: d }).every(([dd, s]) => free(dd)[s] > 0) ? true : 'Booked';
}
async function loadAvail() {
  try { const j = await (await fetch(`/api/availability?from=${todayISO()}&days=400`)).json(); avail = j.dates; if (step === 1) render(); } catch {}
}

function render() {
  fix();
  $('#steps').innerHTML = STEPS.map((s, i) => `<button role="tab" aria-selected="${i === step}" class="${i === step ? 'on' : ''} ${i < step && valid(i) ? 'done' : ''}" data-go="${i}">${s}</button>`).join('');
  $('#stage').innerHTML = [stepStay, stepDate, stepDetails][step]();
  renderSummary();
}

function stepStay() {
  const x = EXPERIENCES[S.experience], days = S.nights;
  const vs = VESSELS.filter((v) => !(v.not || []).includes(x.id)), base = vs.find((v) => (v.included || []).includes(x.id));
  const cur = vs.find((v) => has(v.id)) || base;
  const ex = SIGNATURE.map((id) => EXTRAS.find((a) => a.id === id)).filter((a) => !(a.not || []).includes(x.id));
  const exPrice = (a) => quote({ ...S, date: S.date || addDays(todayISO(), 30), addons: [a.id] }).lines.find((l) => l.addon === a.id)?.amount || a.price;
  return `<h3>Which trip?</h3><p class="sub">Every trip is private and all-inclusive. Prices are per person a night.</p>
  <div class="opts">${Object.values(EXPERIENCES).map((t) => `<label class="opt"><input type="radio" name="experience" value="${t.id}" ${S.experience === t.id ? 'checked' : ''}><span class="price">from ${fmtEUR(Math.round(t.perPersonNight * 0.85))}</span><b>${t.name}</b><small>${t.nightsLabel}, ${t.minGuests} to ${t.maxGuests} guests</small></label>`).join('')}</div>
  <h4 class="grp">The boat</h4>
  <div class="opts ${vs.length > 2 ? "c3" : "c2"}">${vs.map((v) => `<label class="opt"><input type="radio" name="vessel" value="${v.id}" ${cur.id === v.id ? 'checked' : ''}><span class="price">${v.id === base.id ? 'Included' : `+${fmtEUR(v.price - base.price)} a day`}</span><b>${v.name}</b><small>${v.desc}</small></label>`).join('')}</div>
  <h4 class="grp">What is the trip for?</h4><p class="sub" style="margin-top:-8px">No charge. It changes what we lay on.</p>
  <div class="chips">${[{ id: '', name: 'Nothing in particular' }, ...OCCASIONS].map((o) => `<label class="chip"><input type="radio" name="occasion" value="${o.id}" ${(o.id ? has(o.id) : !OCCASIONS.some((z) => has(z.id))) ? 'checked' : ''}><span>${o.name}</span></label>`).join('')}</div>
  ${OCCASIONS.filter((o) => has(o.id)).map((o) => `<p class="perk-note">${o.perk}.</p>`).join('')}
  <h4 class="grp">Add now if you like</h4><p class="sub" style="margin-top:-8px">Everything else can be added from your booking page later.</p>
  <div class="opts c2">${ex.map((a) => `<label class="opt"><input type="checkbox" name="extra" value="${a.id}" ${has(a.id) ? 'checked' : ''}><span class="price">${fmtEUR(exPrice(a))}</span><b>${a.name}</b><small>${a.desc}</small></label>`).join('')}</div>
  <div class="nav-row"><span></span><button class="btn btn-dark" data-go="1">Choose dates</button></div>`;
}

function stepDate() {
  const today = todayISO();
  if (!month) month = (S.date || addDays(today, CONFIG.leadDaysEscape)).slice(0, 7);
  const first = `${month}-01`, startDow = (new Date(first + 'T00:00:00Z').getUTCDay() + 6) % 7;
  const nDays = new Date(Date.UTC(+month.slice(0, 4), +month.slice(5, 7), 0)).getUTCDate();
  const range = S.date ? occupiedSlots(S).map((p) => p[0]) : [];
  let cells = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => `<div class="dow">${d}</div>`).join('') + '<div></div>'.repeat(startDow);
  for (let i = 1; i <= nDays; i++) {
    const d = `${month}-${String(i).padStart(2, '0')}`, ok = dateOk(d);
    const price = quote({ ...S, date: d }, {}).total, deal = ok === true && offers({ ...S, date: d }).some((o) => o.id === 'midweek');
    cells += `<button class="day ${deal ? 'deal ' : ''}${S.date === d ? 'sel' : range.includes(d) ? 'range' : ''}" data-date="${d}" ${ok === true ? '' : 'disabled'} aria-label="Arrive ${nice(d)}, ${ok === true ? fmtEUR(price) : 'not available'}"><span>${i}</span><small>${ok === true ? short(price) : ok === 'Booked' && !(free(d).am > 0 && free(d).pm > 0) ? 'Taken' : ''}</small></button>`;
  }
  const ok = S.date ? dateOk(S.date) : null;
  return `<h3>When would you like to arrive?</h3><p class="sub">Each price is the total for ${S.guests} guests and ${S.nights} night${S.nights > 1 ? 's' : ''}, with your boat and extras. Arrivals Monday to Wednesday are 10% less on the trip${S.guests >= 6 ? `, and groups of ${S.guests >= 10 ? '10' : '6'} or more get ${S.guests >= 10 ? '15' : '10'}% off` : ', and groups of 6 or more get 10% off'}.</p>
  <div class="inline" style="margin:0 0 22px">
    <div><span class="lbl">Guests</span><div class="stepper"><button data-g="-1" aria-label="Fewer guests">−</button><output>${S.guests}</output><button data-g="1" aria-label="More guests">+</button></div></div>
    <div><span class="lbl">Nights</span><div class="stepper"><button data-n="-1" aria-label="Fewer nights">−</button><output>${S.nights}</output><button data-n="1" aria-label="More nights">+</button></div></div>
  </div>
  <div class="cal"><div class="cal-head"><button data-month="-1" ${month > today.slice(0, 7) ? '' : 'disabled'} aria-label="Previous month">‹</button><b>${nice(first, { month: 'long', year: 'numeric' })}</b><button data-month="1" aria-label="Next month">›</button></div>
  <div class="cal-grid">${cells}</div></div>
  <div class="err">${S.date && ok !== true ? 'Part of that trip is taken. Try another day, or one night fewer.' : ''}</div>
  <div class="nav-row"><button class="btn btn-line back" data-go="0">Back</button><button class="btn btn-dark" data-go="2" ${valid(1) ? '' : 'disabled'}>Continue</button></div>`;
}

function stepDetails() {
  const q = currentQuote();
  return `<h3>Your details</h3><p class="sub">Your confirmation, itinerary and booking page arrive the moment you pay.</p>
  <form id="details" novalidate><input class="hp" name="website" tabindex="-1" autocomplete="off" aria-hidden="true">
  <div class="row2"><label class="field"><span>Full name</span><input id="dName" name="name" autocomplete="name" required value="${esc(D.name)}"></label>
  <label class="field"><span>Email</span><input id="dEmail" name="email" type="email" autocomplete="email" required value="${esc(D.email)}"></label></div>
  <div class="row2"><label class="field"><span>Mobile or WhatsApp</span><input id="dPhone" name="phone" type="tel" autocomplete="tel" required value="${esc(D.phone)}"></label>
  <label class="field"><span>At sea, you'd mostly like</span><select id="dFocus" name="focus">${Object.values(FOCUS).map((f) => `<option value="${f.id}" ${S.focus === f.id ? 'selected' : ''}>${f.name}</option>`).join('')}</select></label></div>
  ${S.focus === 'scuba' ? `<label class="field"><span>Dive certification</span><select id="dCert" name="cert"><option value="">Choose one</option>${['None, I’d like a try-dive', 'Open Water', 'Advanced Open Water', 'Rescue or Divemaster', 'Instructor'].map((c) => `<option ${D.cert === c ? 'selected' : ''}>${c}</option>`).join('')}</select></label>` : ''}
  <div class="err" id="bookErr"></div>
  <div class="nav-row"><button type="button" class="btn btn-line back" data-go="1">Back</button><button class="btn btn-gold" id="payBtn" ${busy ? 'disabled' : ''}>${busy ? 'Holding your dates…' : `Pay ${q.payInFull ? '' : 'deposit '}${fmtEUR(q.deposit)}`}</button></div>
  <p style="font-size:14px;color:var(--mute);margin:16px 0 0">Secure card payment by myPOS. Your dates are held while you pay. <a href="/terms">Booking terms</a>.</p></form>`;
}

function checkDetails() {
  const bad = !D.name.trim() || D.name.trim().length < 2 ? ['dName', 'Please add your full name'] : !emailRe.test(D.email.trim()) ? ['dEmail', 'Please check your email address'] : D.phone.replace(/\D/g, '').length < 7 ? ['dPhone', 'Please add a mobile number for the skipper'] : S.focus === 'scuba' && !D.cert ? ['dCert', 'Please choose your dive certification'] : null;
  document.querySelectorAll('#details [aria-invalid]').forEach((el) => el.removeAttribute('aria-invalid'));
  if (!bad) return true;
  const el = document.getElementById(bad[0]); if (el) { el.setAttribute('aria-invalid', 'true'); el.focus(); }
  $('#bookErr').textContent = bad[1]; return false;
}
const currentQuote = () => quote(S, { promoPct: promo.pct });
function renderSummary() {
  const x = EXPERIENCES[S.experience], q = currentQuote();
  const lines = q.lines.slice(1).map((l) => `<li class="${l.offer ? 'off' : ''}"><span>${esc(l.offer ? l.label : l.amount === 0 ? l.label.split(':')[0] : l.label)}</span><span>${l.amount === 0 ? 'Included' : (l.amount < 0 ? '−' : '') + fmtEUR(Math.abs(l.amount))}</span></li>`).join('');
  $('#summary').innerHTML = `<h4>${x.name}</h4><div class="when">${S.date ? `${esc(nice(S.date))} to ${esc(nice(q.endDate))}<br>` : ''}${S.guests} guests, ${S.nights} night${S.nights > 1 ? 's' : ''}</div>
   ${S.date ? `<ul class="lines"><li><span>The trip</span><span>${fmtEUR(q.lines[0]?.amount || 0)}</span></li>${lines}</ul>
   <div class="total"><span>Total, all included</span><b>${fmtEUR(q.total)}</b></div>
   <p class="pg">${fmtEUR(q.perGuest)} a guest${q.saving ? `. Offers save you ${fmtEUR(q.saving)}` : ''}.</p>
   <div class="due"><div class="now"><span>${q.payInFull ? 'Paid in full today' : 'Deposit today'}</span><span>${fmtEUR(q.deposit)}</span></div>${q.balance ? `<div><span>Balance, due ${esc(nice(q.balanceDueDate, { day: 'numeric', month: 'short' }))}</span><span>${fmtEUR(q.balance)}</span></div>` : ''}</div>
   ${q.discount ? `<p class="promo-msg">Includes ${promo.pct}% off with ${esc(promo.code)}</p>` : ''}`
   : `<p class="empty">Choose an arrival day to see the exact price.</p>`}
   <ul class="perks">${q.freeCancelUntil ? `<li>Free cancellation until ${esc(nice(q.freeCancelUntil, { day: 'numeric', month: 'long' }))}</li>` : ''}<li>${esc(x.stay)}</li></ul>`;
  const mb = $('#mbar .btn'); mb.href = S.date ? '#book' : '#consult'; mb.textContent = S.date ? 'Book' : 'Plan my trip';
  $('#mbarTotal').textContent = S.date ? fmtEUR(q.total) : ''; $('#mbarWhat').textContent = S.date ? `${x.short}, ${nice(S.date, { day: 'numeric', month: 'short' })}` : 'Private trips';
}

async function applyPromo(code) {
  code = (code || '').trim().toUpperCase(); if (!code) return;
  const r = await fetch('/api/quote', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ state: S, promo: code }) }).then((r) => r.json()).catch(() => ({}));
  if (r.promoValid) { promo = { code, pct: r.promoPct }; render(); }
}

let leadTimer;
function captureLead() {
  clearTimeout(leadTimer);
  leadTimer = setTimeout(async () => {
    if (!emailRe.test(D.email)) return;
    const r = await fetch('/api/lead', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: D.email, name: D.name, phone: D.phone, state: S }) }).then((r) => r.json()).catch(() => ({}));
    if (r.id) { leadId = r.id; store.set('ch_lead', leadId); }
  }, 700);
}

const stage = $('#stage');
document.addEventListener('click', (e) => {
  const go = e.target.closest('[data-go]'); if (go && !go.disabled) { e.preventDefault(); goto(+go.dataset.go); return; }
  const d = e.target.closest('[data-date]'); if (d) { S.date = d.dataset.date; save(); render(); return; }
  const m = e.target.closest('[data-month]'); if (m) { const [y, mo] = month.split('-').map(Number); month = new Date(Date.UTC(y, mo - 1 + +m.dataset.month, 1)).toISOString().slice(0, 7); render(); return; }
  const g = e.target.closest('[data-g]'); if (g) { const x = EXPERIENCES[S.experience], b = S.guests; S.guests = Math.max(x.minGuests, Math.min(x.maxGuests, S.guests + +g.dataset.g)); if (b === S.guests) toast(+g.dataset.g > 0 ? `${x.short} takes up to ${x.maxGuests} guests` : `${x.short} is for at least ${x.minGuests} guests`); save(); render(); return; }
  const n = e.target.closest('[data-n]'); if (n) { const x = EXPERIENCES[S.experience], b = S.nights; S.nights = Math.max(x.minNights, Math.min(x.maxNights, S.nights + +n.dataset.n)); if (b === S.nights) toast(`${x.name} is ${x.nightsLabel}`); save(); render(); return; }
});
stage.addEventListener('change', (e) => {
  const t = e.target;
  if (t.name === 'experience') { S.experience = t.value; S.date = ''; month = null; save(); render(); }
  if (t.name === 'vessel') { setGroup('vessel', t.value); save(); render(); return; }
  if (t.name === 'occasion') { setGroup('occasion', t.value); save(); render(); return; }
  if (t.name === 'extra') { S.addons = t.checked ? [...S.addons, t.value] : S.addons.filter((a) => a !== t.value); save(); render(); return; }
  if (t.name === 'focus') { S.focus = t.value; save(); render(); }
  if (t.name === 'cert') { D.cert = t.value; save(); }
});
stage.addEventListener('input', (e) => { if (e.target.form?.id === 'details' && ['name', 'email', 'phone'].includes(e.target.name)) { D[e.target.name] = e.target.value; save(); captureLead(); } });
stage.addEventListener('submit', async (e) => {
  e.preventDefault(); if (busy) return;
  if (!checkDetails()) return;
  busy = true; render();
  try {
    const r = await fetch('/api/book', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ state: S, details: D, promo: promo.code, leadId, website: e.target.website?.value }) });
    const j = await r.json();
    if (!r.ok) throw new Error(j.error || 'Something went wrong');
    store.set('ch_last', { ref: j.ref, t: j.token });
    location.href = j.payUrl;
  } catch (x) {
    busy = false; render(); $('#bookErr').textContent = x.message;
    if (/taken/.test(x.message)) { S.date = ''; loadAvail(); }
  }
});




// ---------- the consultant: first stop for every visitor ----------
const consultant = mountConsultant($('#consult'), {
  firstFree(plan, from) {
    const st = { ...S, experience: plan.trip, nights: plan.nights, guests: plan.guests, addons: plan.addons };
    const fits = (d) => daysBetween(todayISO(), d) >= CONFIG.leadDaysEscape && avail[d] && occupiedSlots({ ...st, date: d }).every(([dd, s]) => free(dd)[s] > 0);
    let fallback = null;
    for (let k = 0; k < 120; k++) {
      const d = addDays(from, k); if (!fits(d)) continue;
      fallback ??= d;
      const dow = new Date(d + 'T00:00:00Z').getUTCDay(); if (dow >= 1 && dow <= 3) return d;
    }
    return fallback;
  },
  apply(st) {
    Object.assign(S, { experience: st.experience, focus: st.focus, nights: st.nights, guests: st.guests, addons: [...st.addons], date: st.date });
    if (!S.date || dateOk(S.date) !== true) S.date = '';
    month = (st.date || addDays(todayISO(), CONFIG.leadDaysEscape)).slice(0, 7); save();
    goto(1); toast('Your plan is in. Choose your arrival day, or keep the one suggested.');
  },
});
document.addEventListener('click', (e) => { if (e.target.closest('a[href="#consult"]')) setTimeout(() => consultant.focus(), 450); });

addEventListener('error', () => toast('Something went wrong. Please refresh the page.'));
addEventListener('unhandledrejection', () => toast('Something went wrong. Please refresh the page.'));

(async () => {
  const p = new URLSearchParams(location.search);
  if (p.get('resume')) {
    const r = await fetch(`/api/resume/${encodeURIComponent(p.get('resume'))}`).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    if (r) { if (r.state && EXPERIENCES[r.state.experience]) Object.assign(S, r.state); Object.assign(D, { name: r.name || D.name, email: r.email || D.email, phone: r.phone || D.phone }); leadId = p.get('resume'); store.set('ch_lead', leadId); toast('Welcome back. Your plan is as you left it.'); }
  }
  if (p.get('promo')) await applyPromo(p.get('promo'));
  if (p.get('resume') || p.get('promo')) history.replaceState(null, '', location.pathname + location.hash);
  if (S.date && daysBetween(todayISO(), S.date) < CONFIG.leadDaysEscape) S.date = '';
  step = S.date ? 1 : 0;
  render(); await loadAvail(); if (S.date && dateOk(S.date) !== true) S.date = ''; render();
})();
