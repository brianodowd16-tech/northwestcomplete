import { CONFIG, EXPERIENCES, FOCUS, ADDONS, quote, seasonFactor, addDays, todayISO, daysBetween, fmtEUR, occupiedSlots } from './catalog.js';

const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const store = { get: (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } }, set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} } };
const toast = (m) => { const t = $('#toast'); t.textContent = m; t.classList.add('show'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 3200); };
const short = (n) => n >= 1000 ? `€${(n / 1000).toFixed(n >= 10000 ? 0 : 1).replace('.0', '')}k` : `€${n}`;

let S = Object.assign({ experience: 'full', focus: '', date: '', slot: 'am', nights: 4, guests: 2, addons: [] }, store.get('ch_state', {}));
let D = Object.assign({ name: '', email: '', phone: '', cert: '', notes: '' }, store.get('ch_details', {}));
let step = 0, promo = { code: '', pct: 0 }, leadId = store.get('ch_lead', null), avail = {}, month = null, busy = false;
const save = () => { store.set('ch_state', S); store.set('ch_details', D); };

// ---------- static content ----------
const wa = `https://wa.me/${CONFIG.whatsapp}?text=${encodeURIComponent('Hi complete., I’d like to plan a charter in Malta.')}`;
['#waLink', '#waFloat', '#waFoot'].forEach((s) => ($(s).href = wa));
$('#mailLink').href = `mailto:${CONFIG.email}`; $('#mailLink').textContent = CONFIG.email; $('#yr').textContent = new Date().getFullYear();

// Seeded pseudo-random so the charts look the same on every visit
const rng = (seed) => () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
// Bathymetric contour lines: wobbly closed rings around an "island" centre
function contours(w, h, cx, cy, rings, seed, step = 26, labels = true) {
  const r = rng(seed), harm = Array.from({ length: 5 }, (_, k) => ({ a: r() * 0.22 / (k + 1), p: r() * 6.28, f: k + 2 }));
  let out = '';
  for (let i = 1; i <= rings; i++) {
    const R = i * step, pts = [];
    for (let t = 0; t <= 64; t++) {
      const th = (t / 64) * Math.PI * 2;
      const k = 1 + harm.reduce((s, q) => s + q.a * Math.sin(q.f * th + q.p + i * 0.07), 0);
      pts.push([cx + Math.cos(th) * R * k * 1.35, cy + Math.sin(th) * R * k]);
    }
    out += `<path class="${i % 5 === 0 ? 'major' : ''}" d="M${pts.map((q) => q.map((v) => v.toFixed(1)).join(' ')).join('L')}Z"/>`;
    if (labels && i % 5 === 0) { const q = pts[8]; out += `<text x="${q[0].toFixed(0)}" y="${q[1].toFixed(0)}">${i * 2} m</text>`; }
  }
  return out;
}
$('#contours').setAttribute('viewBox', '0 0 1440 900');
$('#contours').innerHTML = contours(1440, 900, 1120, 260, 34, 7, 24) + '<g opacity=".7"><line x1="0" y1="660" x2="1440" y2="660" stroke="rgba(226,194,140,.12)" stroke-dasharray="2 6"/><line x1="980" y1="0" x2="980" y2="900" stroke="rgba(226,194,140,.12)" stroke-dasharray="2 6"/></g>';

const plate = (seed, cx, cy, extra = '') => `<svg viewBox="0 0 400 250" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-opacity=".38" stroke-width="1">${contours(400, 250, cx, cy, 16, seed, 13, false)}</g>${extra}</svg>`;
const ART = {
  half: plate(11, 300, 60, '<circle cx="300" cy="60" r="26" fill="#e2c28c" opacity=".9"/><path d="M0 150h400" stroke="#e2c28c" stroke-opacity=".5"/>'),
  full: plate(23, 120, 120, '<path d="M150 150l40-62v62zM135 152h80l-10 14h-62z" fill="#f2eee4" opacity=".85"/>'),
  escape: plate(5, 240, 200, '<path d="M60 90h70v70H60zM72 102h18v18H72zM100 102h18v18H100z" fill="none" stroke="#e2c28c" stroke-width="1.4"/><circle cx="320" cy="70" r="16" fill="none" stroke="#e2c28c"/>'),
};
$('#xcards').innerHTML = Object.values(EXPERIENCES).map((x, i) => `
  <article class="card"><div class="art">${ART[x.id]}<span class="tag">PLATE 0${i + 1} · ${x.kind === 'stay' ? `${x.minNights}–${x.maxNights} NIGHTS` : `${x.hours} HRS · ≤${x.maxGuests} GUESTS`}</span><span class="no">${['i', 'ii', 'iii'][i]}</span></div><div class="body">
    <h3>${x.name}</h3><p style="color:var(--mute);margin:0 0 10px">${x.blurb}</p>
    <div class="from">From<b>${fmtEUR(Math.round((x.base || x.perPersonNight) * 0.85))}</b>${x.kind === 'stay' ? 'per person · per night' : `per boat · ${x.includedGuests} guests`}</div>
    <ul class="ticks">${x.includes.map((t) => `<li>${t}</li>`).join('')}</ul>
    <a class="btn ${x.id === 'full' ? 'btn-dark' : 'btn-line'}" href="#book" data-pick="${x.id}">Check dates</a></div></article>`).join('');

const ICON = {
  spear: '<svg viewBox="0 0 54 54" fill="none" stroke="currentColor" stroke-width="1.2"><path d="M6 48 44 10M44 10l-9 2M44 10l-2 9M38 16l-6 1M38 16l-1 6"/><path d="M14 30c4-2 8-2 10 2-2 4-6 4-10 2z"/></svg>',
  scuba: '<svg viewBox="0 0 54 54" fill="none" stroke="currentColor" stroke-width="1.2"><path d="M8 30c8-10 30-10 38 0-8 10-30 10-38 0z"/><circle cx="27" cy="30" r="5"/><path d="M27 6v8M23 10h8M40 8c2 2 2 5 0 7M44 5c4 4 4 10 0 14"/></svg>',
  biggame: '<svg viewBox="0 0 54 54" fill="none" stroke="currentColor" stroke-width="1.2"><path d="M8 4c0 18 6 30 22 34"/><path d="M30 38c0 6 4 10 10 8"/><path d="M18 30c6-6 18-6 26 2-8 8-20 8-26 2l-4 4v-10z"/><circle cx="38" cy="31" r="1" fill="currentColor"/></svg>',
  mixed: '<svg viewBox="0 0 54 54" fill="none" stroke="currentColor" stroke-width="1.2"><circle cx="27" cy="27" r="20"/><path d="M27 27 15 15l16 8zM27 27l12 12-16-8z"/><path d="M7 27h4M43 27h4M27 7v4M27 43v4"/></svg>',
};
const icons = { spear: '', scuba: '', biggame: '', mixed: '' };
$('#pcards').innerHTML = Object.values(FOCUS).map((f, i) => `<div class="pursuit"><div class="depth"><span>0${i + 1}</span><span>${['−8 TO −22 M', '−12 TO −40 M', 'SURFACE · BLUE WATER', 'ANY DEPTH'][i]}</span></div>${ICON[f.id]}<h3>${f.name}</h3><p>${f.note}</p></div>`).join('');

// Tide table: monthly sea temperature line over pricing bars, with what's biting
const TEMP = [15, 15, 15, 16, 19, 22, 25, 27, 26, 23, 20, 17];
const CATCH = ['Dentex', 'Grouper', 'Wrecks', 'Amberjack', 'Bluefin', 'Bluefin', 'Warmest', 'Lampuki', 'Dorado', 'Lampuki', 'Tuna', 'Reefs'];
const MON = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
(() => {
  const W = 1100, H = 300, cw = W / 12, y = (t) => 230 - (t - 12) * 11;
  let g = '';
  MON.forEach((m, i) => {
    const f = seasonFactor(`2026-${String(i + 1).padStart(2, '0')}-01`).factor, bh = f * 120;
    g += `<rect class="bar ${f > 1 ? 'peak' : ''}" x="${i * cw + 8}" y="${260 - bh}" width="${cw - 16}" height="${bh}"/>`;
    g += `<text x="${i * cw + cw / 2}" y="285" text-anchor="middle">${m}</text><text class="catch" x="${i * cw + cw / 2}" y="${252}" text-anchor="middle">${CATCH[i].toUpperCase()}</text>`;
    g += `<text class="t" x="${i * cw + cw / 2}" y="${y(TEMP[i]) - 12}" text-anchor="middle">${TEMP[i]}°</text>`;
  });
  const pts = TEMP.map((t, i) => [i * cw + cw / 2, y(t)]);
  const d = pts.map((p, i) => (i ? 'L' : 'M') + p.join(' ')).join('');
  g += `<path class="line" d="${d}"/>` + pts.map((p) => `<circle cx="${p[0]}" cy="${p[1]}" r="3.5" fill="#061730" stroke="#e2c28c" stroke-width="1.5"/>`).join('');
  const cm = new Date().getMonth();
  g += `<rect x="${cm * cw + 2}" y="0" width="${cw - 4}" height="295" fill="none" stroke="#e0573a" stroke-dasharray="3 4"/><text x="${cm * cw + cw / 2}" y="-6" text-anchor="middle" style="fill:#e0573a">NOW</text>`;
  $('#season').innerHTML = `<svg viewBox="0 -14 ${W} ${H + 14}" role="img" aria-label="Sea temperature by month, from 15 degrees in winter to 27 in August">${g}</svg>`;
  $('#wtemp').textContent = `${TEMP[cm]} °C`;
  const sf = seasonFactor(todayISO());
  $('#wseason').textContent = `${sf.label.replace(' season', '')}${sf.factor < 1 ? ' · −15%' : sf.factor > 1 ? ' · peak' : ''}`;
})();
// Panels: full-bleed chart art
$('#panel1').insertAdjacentHTML('afterbegin', `<svg class="bg" viewBox="0 0 600 540" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><g fill="none" stroke="#e2c28c" stroke-opacity=".3">${contours(600, 540, 420, 180, 26, 41, 16, false)}</g><path d="M80 380 c40-30 90-30 130 0 c-40 30-90 30-130 0z M210 380 l24-18 v36z" fill="none" stroke="#e2c28c" stroke-width="1.5"/></svg>`);
$('#panel2').insertAdjacentHTML('afterbegin', `<svg class="bg" viewBox="0 0 600 540" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><g fill="none" stroke="#e2c28c" stroke-opacity=".3">${contours(600, 540, 160, 380, 26, 77, 16, false)}</g>${[0, 1, 2, 3, 4].map((k) => `<circle cx="${430 + k * 6}" cy="${150 - k * 22}" r="${4 + k * 2}" fill="none" stroke="#f2eee4" stroke-opacity=".6"/>`).join('')}</svg>`);

// Depth gauge follows scroll
const gdot = $('#gdot'), gval = $('#gval');
const depth = () => { const f = Math.min(1, scrollY / Math.max(1, document.body.scrollHeight - innerHeight)); gdot.style.top = `${f * 210}px`; gval.textContent = `DEPTH ${(f * 40).toFixed(1)} M`; };
addEventListener('scroll', depth, { passive: true });

// nav + reveal + mobile bar
const nav = $('#nav'), mbar = $('#mbar');
addEventListener('scroll', () => { nav.classList.toggle('solid', scrollY > 40); const b = $('#book').getBoundingClientRect(); mbar.classList.toggle('show', scrollY > innerHeight * 0.8 && !(b.top < innerHeight && b.bottom > 0)); }, { passive: true });
const io = new IntersectionObserver((es) => es.forEach((e) => e.isIntersecting && (e.target.classList.add('in'), io.unobserve(e.target))), { threshold: 0.12 });
document.querySelectorAll('.reveal').forEach((el) => io.observe(el));
document.addEventListener('click', (e) => {
  const a = e.target.closest('[data-pick]'); if (!a) return;
  S.experience = a.dataset.pick; S.date = ''; fixGuests(); goto(S.focus ? 1 : 0, false);
});
$('#quick').addEventListener('submit', (e) => {
  e.preventDefault(); const f = new FormData(e.target);
  S.experience = f.get('experience'); S.focus = f.get('focus'); S.guests = +f.get('guests'); S.date = ''; fixGuests(); goto(1, false);
  $('#book').scrollIntoView({ behavior: 'smooth' });
});

// ---------- booking wizard ----------
const STEPS = ['Experience', 'Dates', 'Extras', 'Details'];
function fixGuests() { const x = EXPERIENCES[S.experience]; S.guests = Math.max(x.minGuests, Math.min(x.maxGuests, S.guests)); if (x.kind === 'stay') S.nights = Math.max(x.minNights, Math.min(x.maxNights, S.nights || 4)); S.addons = S.addons.filter((a) => !(ADDONS.find((z) => z.id === a).not || []).includes(S.experience)); }
const valid = (i) => [() => S.experience && S.focus, () => S.date && dateOk(S.date) === true, () => true, () => D.name.trim().length > 1 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(D.email) && D.phone.replace(/\D/g, '').length >= 7 && (S.focus !== 'scuba' || D.cert)][i]();
function goto(i, scroll = true) {
  for (let k = 0; k < i; k++) if (!valid(k)) { i = k; break; }
  step = i; render(); if (scroll) $('#book').scrollIntoView({ behavior: 'smooth' }); save();
}

function free(d) { return avail[d] || { am: 0, pm: 0 }; }
function dateOk(d) {
  const x = EXPERIENCES[S.experience];
  const lead = x.kind === 'stay' ? CONFIG.leadDaysEscape : CONFIG.leadDaysCharter;
  if (daysBetween(todayISO(), d) < lead) return 'Too soon';
  if (!avail[d]) return 'Loading';
  const pairs = occupiedSlots({ ...S, date: d });
  return pairs.every(([dd, s]) => free(dd)[s] > 0) ? true : x.id === 'half' && (free(d).am > 0 || free(d).pm > 0) ? 'Other slot' : 'Booked';
}

async function loadAvail() {
  try {
    const r = await fetch(`/api/availability?from=${todayISO()}&days=400`); const j = await r.json();
    avail = j.dates; if (step === 1) render();
  } catch { /* offline: calendar shows loading */ }
}

function render() {
  fixGuests();
  $('#steps').innerHTML = STEPS.map((s, i) => `<button role="tab" aria-selected="${i === step}" class="${i === step ? 'on' : ''} ${i < step && valid(i) ? 'done' : ''}" data-go="${i}">Stop ${i + 1}/4<small>${s}</small></button>`).join('');
  $('#stage').innerHTML = [stepExperience, stepDate, stepExtras, stepDetails][step]();
  renderSummary();
}

function stepExperience() {
  return `<h3>What are we planning?</h3><p class="sub">Every option is fully private. You can change anything later.</p>
  <div class="opts c3">${Object.values(EXPERIENCES).map((x) => `<label class="opt"><input type="radio" name="experience" value="${x.id}" ${S.experience === x.id ? 'checked' : ''}><b>${x.name}</b><small>${x.kind === 'stay' ? `from ${fmtEUR(Math.round(x.perPersonNight * 0.85))} pp/night` : `from ${fmtEUR(Math.round(x.base * 0.85))} per boat · ${x.hours}h`}</small></label>`).join('')}</div>
  <div class="addcat">Your pursuit</div>
  <div class="opts c2">${Object.values(FOCUS).map((f) => `<label class="opt"><input type="radio" name="focus" value="${f.id}" ${S.focus === f.id ? 'checked' : ''}><b>${f.name}</b><small>${f.note}</small></label>`).join('')}</div>
  <div class="nav-row"><span></span><button class="btn btn-dark" data-go="1" ${valid(0) ? '' : 'disabled'}>Choose dates</button></div>`;
}

function stepDate() {
  const x = EXPERIENCES[S.experience];
  const today = todayISO();
  if (!month) month = (S.date || addDays(today, x.kind === 'stay' ? CONFIG.leadDaysEscape : CONFIG.leadDaysCharter)).slice(0, 7);
  const first = `${month}-01`, startDow = (new Date(first + 'T00:00:00Z').getUTCDay() + 6) % 7;
  const nDays = new Date(Date.UTC(+month.slice(0, 4), +month.slice(5, 7), 0)).getUTCDate();
  const range = S.date ? occupiedSlots(S).map((p) => p[0]) : [];
  let cells = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'].map((d) => `<div class="dow">${d}</div>`).join('') + '<div></div>'.repeat(startDow);
  for (let i = 1; i <= nDays; i++) {
    const d = `${month}-${String(i).padStart(2, '0')}`, ok = dateOk(d);
    const price = quote({ ...S, date: d, addons: [] }, {}).total;
    const fa = free(d), few = ok === true && (fa.am + fa.pm) <= CONFIG.vessels;
    const label = ok === true ? short(price) : ok === 'Other slot' ? 'PM/AM' : ok === 'Too soon' || ok === 'Loading' ? '' : 'Full';
    cells += `<button class="day ${S.date === d ? 'sel' : range.includes(d) ? 'range' : ''} ${few ? 'few' : ''}" data-date="${d}" ${ok === true || ok === 'Other slot' ? '' : 'disabled'} aria-label="${d} ${ok === true ? fmtEUR(price) : ok}"><span>${i}</span><small>${label}</small></button>`;
  }
  const prevOk = month > today.slice(0, 7);
  const half = x.id === 'half' && S.date ? `<div><span class="lbl">Time</span><div class="opts c2" style="min-width:300px">${['am', 'pm'].map((s) => `<label class="opt ${free(S.date)[s] > 0 ? '' : 'dis'}"><input type="radio" name="slot" value="${s}" ${S.slot === s ? 'checked' : ''}><b>${s === 'am' ? 'Morning' : 'Afternoon'}</b><small>${s === 'am' ? '09:00–13:00' : '14:00–18:00 · sunset'}</small></label>`).join('')}</div></div>` : '';
  const ok = S.date ? dateOk(S.date) : null;
  return `<h3>When, and who’s coming?</h3><p class="sub">Live availability across our ${CONFIG.vessels} vessels. Prices shown for your group.</p>
  <div class="cal"><div class="cal-head"><button data-month="-1" ${prevOk ? '' : 'disabled'} aria-label="Previous month">←</button><b>${new Date(first + 'T00:00:00Z').toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })}</b><button data-month="1" aria-label="Next month">→</button></div>
  <div class="cal-grid">${cells}</div><div class="legend"><span><i></i>Last boat available</span><span>Winter dates are 15% less · peak Jun–Sep</span></div></div>
  <div class="inline">
    <div><span class="lbl">Guests</span><div class="stepper"><button data-g="-1" aria-label="Fewer guests">−</button><output>${S.guests}</output><button data-g="1" aria-label="More guests">+</button></div></div>
    ${x.kind === 'stay' ? `<div><span class="lbl">Nights</span><div class="stepper"><button data-n="-1" aria-label="Fewer nights">−</button><output>${S.nights}</output><button data-n="1" aria-label="More nights">+</button></div></div>` : ''}
    ${half}
  </div>
  <div class="err">${S.date && ok !== true && ok !== 'Other slot' ? 'Some of those dates are taken. Try another start date or fewer nights.' : ''}</div>
  <div class="nav-row"><button class="btn btn-line back" data-go="0">Back</button><button class="btn btn-dark" data-go="2" ${valid(1) ? '' : 'disabled'}>Add finishing touches</button></div>`;
}

function stepExtras() {
  const cats = [...new Set(ADDONS.map((a) => a.cat))];
  const unit = { booking: '', person: ' pp', day: ' / day', personDay: ' pp / day' };
  return `<h3>Finishing touches</h3><p class="sub">All optional. You can also add them later from your booking page.</p>
  ${cats.map((c) => `<div class="addcat">${c}</div><div class="opts c2">${ADDONS.filter((a) => a.cat === c && !(a.not || []).includes(S.experience)).map((a) => `<label class="opt"><input type="checkbox" name="addon" value="${a.id}" ${S.addons.includes(a.id) ? 'checked' : ''}><span class="price">${fmtEUR(a.price)}${unit[a.unit]}</span><b>${a.name}</b><small>${a.desc}</small></label>`).join('')}</div>`).join('')}
  <div class="nav-row"><button class="btn btn-line back" data-go="1">Back</button><button class="btn btn-dark" data-go="3">Continue</button></div>`;
}

function stepDetails() {
  const q = currentQuote();
  return `<h3>Almost there</h3><p class="sub">We use these details only for your trip. Your concierge will WhatsApp you to finalise the plan.</p>
  <form id="details" novalidate><input class="hp" name="website" tabindex="-1" autocomplete="off" aria-hidden="true">
  <div class="row2"><label class="field"><span>Full name</span><input name="name" autocomplete="name" required value="${esc(D.name)}"></label>
  <label class="field"><span>Email</span><input name="email" type="email" autocomplete="email" required value="${esc(D.email)}"></label></div>
  <div class="row2"><label class="field"><span>Mobile / WhatsApp</span><input name="phone" type="tel" autocomplete="tel" required placeholder="+44 7700 900000" value="${esc(D.phone)}"></label>
  <label class="field"><span>Dive certification${S.focus === 'scuba' ? '' : ' <small style="font-weight:400;color:var(--mute)">(optional)</small>'}</span><select name="cert"><option value="">Select…</option>${['None, I want a try-dive', 'Open Water', 'Advanced Open Water', 'Rescue / Divemaster', 'Instructor', 'Freediving certified'].map((c) => `<option ${D.cert === c ? 'selected' : ''}>${c}</option>`).join('')}</select></label></div>
  <label class="field"><span>Anything we should know? <small style="font-weight:400;color:var(--mute)">(occasion, allergies, hotel for pick-up)</small></span><textarea name="notes" rows="3">${esc(D.notes)}</textarea></label>
  <div class="err" id="bookErr"></div>
  <div class="nav-row"><button type="button" class="btn btn-line back" data-go="2">Back</button><button class="btn btn-gold" id="payBtn" ${busy ? 'disabled' : ''}>${busy ? 'Securing your dates…' : `Pay ${fmtEUR(q.deposit)} securely`}</button></div>
  <p style="font-size:13px;color:var(--mute);margin:16px 0 0">🔒 Secure card payment via myPOS. Your dates are held for ${CONFIG.holdMinutes} minutes while you pay. By booking you agree to our <a href="/terms">terms</a>.</p></form>`;
}

const currentQuote = () => quote(S, { promoPct: promo.pct });
function renderSummary() {
  const x = EXPERIENCES[S.experience], q = currentQuote();
  const when = S.date ? new Date(S.date + 'T00:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : 'Choose a date';
  const what = `${FOCUS[S.focus]?.name || 'Choose a pursuit'} · ${S.guests} guest${S.guests > 1 ? 's' : ''}${x.kind === 'stay' ? ` · ${S.nights} nights` : x.id === 'half' && S.date ? ` · ${S.slot === 'pm' ? 'afternoon' : 'morning'}` : ''}`;
  const endLbl = q.endDate && x.kind === 'stay' ? new Date(q.endDate + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }).toUpperCase() : x.id === 'half' ? (S.slot === 'pm' ? '18:00' : '13:00') : '17:00';
  const startLbl = S.date ? new Date(S.date + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }).toUpperCase() : '— —';
  $('#summary').innerHTML = `<div class="pass"><span class="eyebrow" style="margin:0">Boarding pass</span>
   <div class="route"><div><small>DEPART</small><b>${startLbl}</b><small>GRAND HARBOUR</small></div><svg viewBox="0 0 52 20" fill="none" stroke="currentColor"><path d="M0 10h46M40 4l6 6-6 6"/><circle cx="10" cy="10" r="2" fill="currentColor"/></svg><div class="r"><small>RETURN</small><b>${S.date ? endLbl : '— —'}</b><small>${x.kind === 'stay' ? `${S.nights} NIGHTS` : `${x.hours} HOURS`}</small></div></div>
   <h4>${x.name}</h4><div class="what">${esc(when)}<br>${esc(what)}</div></div>
   <div class="tear"><i></i></div><div class="stub">
   ${S.date ? `<ul class="lines">${q.lines.map((l) => `<li><span>${esc(l.label)}${l.note ? ` <small style="opacity:.6">· ${esc(l.note)}</small>` : ''}</span><span>${fmtEUR(l.amount)}</span></li>`).join('')}${q.discount ? `<li class="disc"><span>Promo ${esc(promo.code)} −${promo.pct}%</span><span>−${fmtEUR(q.discount)}</span></li>` : ''}</ul>
   <div class="total"><span>Total</span><b>${fmtEUR(q.total)}</b></div>
   <div class="due"><div class="now"><span>${q.payInFull ? 'Pay in full today' : 'Deposit today · 30%'}</span><span>${fmtEUR(q.deposit)}</span></div>${q.balance ? `<div><span>Balance by ${q.balanceDueDate}</span><span>${fmtEUR(q.balance)}</span></div>` : ''}</div>`
   : `<p class="empty">Choose a date to see your exact price. Everything is shown upfront, including taxes.</p>`}
   <ul class="perks">${(q.freeCancelUntil ? [`Free cancellation until ${q.freeCancelUntil}`] : []).concat(x.includes.slice(0, 3)).map((p) => `<li>${esc(p)}</li>`).join('')}</ul>
   <div class="promo"><input id="promoIn" placeholder="Promo code" value="${esc(promo.code)}" aria-label="Promo code"><button id="promoBtn">Apply</button></div><div class="promo-msg" id="promoMsg">${promo.pct ? `✓ ${promo.pct}% off applied` : ''}</div>
   <div class="barcode" aria-hidden="true"></div><div class="ref"><span>COMPLETE.HOLIDAY</span><span>${(S.experience + (S.date || '')).toUpperCase().replace(/-/g, '')}</span></div></div>`;
  $('#mbarTotal').textContent = S.date ? fmtEUR(q.total) : ''; $('#mbarWhat').textContent = S.date ? `${x.name} · ${when}` : 'Private charters from €1,233';
}

async function applyPromo(code, silent) {
  code = (code || '').trim().toUpperCase(); if (!code) return;
  const r = await fetch('/api/quote', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ state: S, promo: code }) }).then((r) => r.json()).catch(() => ({}));
  if (r.promoValid) { promo = { code, pct: r.promoPct }; render(); if (!silent) toast(`${r.promoPct}% off applied`); }
  else if (!silent) { $('#promoMsg').textContent = 'That code isn’t valid or has expired'; }
}

let leadTimer;
function captureLead() {
  clearTimeout(leadTimer);
  leadTimer = setTimeout(async () => {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(D.email)) return;
    const r = await fetch('/api/lead', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: D.email, name: D.name, phone: D.phone, state: S }) }).then((r) => r.json()).catch(() => ({}));
    if (r.id) { leadId = r.id; store.set('ch_lead', leadId); }
  }, 700);
}

// events
const stage = $('#stage');
document.addEventListener('click', (e) => {
  const go = e.target.closest('[data-go]'); if (go && !go.disabled) { e.preventDefault(); goto(+go.dataset.go); return; }
  const d = e.target.closest('[data-date]'); if (d) { S.date = d.dataset.date; const f = free(S.date); if (S.experience === 'half' && !(f[S.slot] > 0)) S.slot = f.am > 0 ? 'am' : 'pm'; save(); render(); return; }
  const m = e.target.closest('[data-month]'); if (m) { const [y, mo] = month.split('-').map(Number); const dt = new Date(Date.UTC(y, mo - 1 + +m.dataset.month, 1)); month = dt.toISOString().slice(0, 7); render(); return; }
  const g = e.target.closest('[data-g]'); if (g) { const x = EXPERIENCES[S.experience]; S.guests = Math.max(x.minGuests, Math.min(x.maxGuests, S.guests + +g.dataset.g)); if (S.guests === x.maxGuests && +g.dataset.g > 0) toast(`For more than ${x.maxGuests}, send us a bespoke request`); save(); render(); return; }
  const n = e.target.closest('[data-n]'); if (n) { const x = EXPERIENCES[S.experience]; S.nights = Math.max(x.minNights, Math.min(x.maxNights, S.nights + +n.dataset.n)); save(); render(); return; }
  if (e.target.id === 'promoBtn') applyPromo($('#promoIn').value);
});
stage.addEventListener('change', (e) => {
  const t = e.target;
  if (t.name === 'experience') { S.experience = t.value; S.date = ''; month = null; }
  else if (t.name === 'focus') S.focus = t.value;
  else if (t.name === 'slot') S.slot = t.value;
  else if (t.name === 'addon') S.addons = t.checked ? [...S.addons, t.value] : S.addons.filter((a) => a !== t.value);
  else return;
  save(); render();
  if (t.name === 'focus' && valid(0)) setTimeout(() => goto(1, false), 250);
});
stage.addEventListener('input', (e) => { if (e.target.form?.id === 'details' && e.target.name in D) { D[e.target.name] = e.target.value; save(); if (['email', 'name', 'phone'].includes(e.target.name)) captureLead(); } });
stage.addEventListener('submit', async (e) => {
  e.preventDefault(); if (busy) return;
  const err = $('#bookErr');
  if (!valid(3)) { err.textContent = !D.name.trim() ? 'Please add your name' : !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(D.email) ? 'Please check your email address' : D.phone.replace(/\D/g, '').length < 7 ? 'Please add a mobile number' : 'Please tell us your dive certification'; return; }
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

$('#enquiry').addEventListener('submit', async (e) => {
  e.preventDefault(); const f = Object.fromEntries(new FormData(e.target)); const m = $('#enqMsg');
  const r = await fetch('/api/enquiry', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...f, state: S }) }).then((r) => r.json()).catch(() => ({ error: 'Network error. Please WhatsApp us instead.' }));
  if (r.ok) { e.target.reset(); m.style.color = 'var(--ok)'; m.textContent = 'Thank you. A concierge will reply personally, usually within the hour.'; } else m.textContent = r.error;
});

// resume links from abandoned-quote emails, and promo deep links
(async () => {
  const p = new URLSearchParams(location.search);
  if (p.get('resume')) {
    const r = await fetch(`/api/resume/${encodeURIComponent(p.get('resume'))}`).then((r) => r.ok ? r.json() : null).catch(() => null);
    if (r) { if (r.state) Object.assign(S, r.state); Object.assign(D, { name: r.name || D.name, email: r.email || D.email, phone: r.phone || D.phone }); leadId = p.get('resume'); store.set('ch_lead', leadId); toast('Welcome back. Your plan is restored.'); }
  }
  if (p.get('promo')) await applyPromo(p.get('promo'), false);
  if (p.get('resume') || p.get('promo')) history.replaceState(null, '', location.pathname + location.hash);
  if (S.date && daysBetween(todayISO(), S.date) < CONFIG.leadDaysCharter) S.date = '';
  step = 0; for (let i = 0; i < 3; i++) if (valid(i)) step = i + 1; else break;
  step = Math.min(step, S.date ? 2 : step);
  render(); await loadAvail(); if (S.date && dateOk(S.date) !== true) { S.date = ''; } render();
})();
