import { CONFIG, CURRENCIES, guessCurrency, quote, fmt, fmtShort, span } from './pricing.js';
import { postForm } from './app-pay.js';
const $ = (s) => document.querySelector(s);
const esc = (v) => String(v ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
let saved = {}; try { saved = JSON.parse(localStorage.getItem('cw2') || '{}'); } catch {}
const S = Object.assign({ step: 0, date: '', packageId: 'archipelago', guests: 150, addons: [], name: '', email: '', phone: '', country: '', notes: '', month: null, cur: guessCurrency() }, saved, { busy: false, done: '' });
const save = () => { try { localStorage.setItem('cw2', JSON.stringify({ ...S, busy: false, done: '' })); } catch {} };
let booked = new Set();
const STEPS = ['Dates', 'Commission', 'Guests', 'Experiences', 'Details'];
const MIN = new Date(Date.now() + CONFIG.leadDays * 864e5);
const iso = (d) => d.toISOString().slice(0, 10);
const long = (d) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const F = (n) => fmt(n, S.cur);

$('#yr').textContent = new Date().getFullYear();
$('#wa').href = `https://wa.me/${CONFIG.whatsapp}?text=${encodeURIComponent('Hello, I would like to speak with a planner about a wedding in Malta.')}`;
addEventListener('scroll', () => $('#nav').classList.toggle('solid', scrollY > 40), { passive: true });

// chart grid
$('#grid').innerHTML = [...Array(11)].map((_, i) => `<line x1="${i * 100}" y1="0" x2="${i * 100}" y2="620"/>`).join('') + [...Array(7)].map((_, i) => `<line x1="0" y1="${i * 100}" x2="1000" y2="${i * 100}"/>`).join('');

// currency
$('#cur').innerHTML = CURRENCIES.map((c) => `<option ${c === S.cur ? 'selected' : ''}>${c}</option>`).join('');
$('#cur').onchange = (e) => { S.cur = e.target.value; drawPkgs(); render(); };

// manifest
const PIN = [[782, 414], [250, 182], [640, 292], [442, 272], [700, 470], [520, 300], [170, 212], [930, 330], [650, 400]];
const MAN = [
  ['Superyachts', 'A 60 m+ flagship with tenders, water toys and a crew on call for all three days. Add a second yacht to make a flotilla.', '35°53′N 14°31′E'],
  ['Helicopters', 'Fly from Valletta to Gozo in twelve minutes, over the cliffs, coves and citadels.', '36°02′N 14°15′E'],
  ['Seaplanes', 'Guests touch down on the water and step onto a jetty set for champagne.', '35°54′N 14°31′E'],
  ['Skydiving', 'Tandem jumps over the Blue Lagoon with world-class instructors, filmed in 4K.', '36°00′N 14°19′E'],
  ['Championship golf', 'Private tee times with a touring professional, caddies and a long lunch on the terrace.', '35°53′N 14°28′E'],
  ['Wakeboarding', 'Pro riders, tow boats, eFoils and seabobs in glass-calm northern bays.', '35°58′N 14°21′E'],
  ['Diving', 'Wrecks, caves and 40 m visibility. Certified divers explore and beginners are guided.', '36°03′N 14°11′E'],
  ['Big-game fishing', 'Chase bluefin tuna offshore at dawn, then eat the catch at dinner.', '35°50′N 14°45′E'],
  ['Spa & wellness', 'A five-star resort spa reserved entirely for your wedding party.', '35°55′N 14°29′E'],
];
const ROM = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX'];
$('#manifest').innerHTML = MAN.map(([h, p, ll], i) => `<div class="mrow" data-i="${i}" tabindex="0"><span class="ix">${ROM[i]}</span><div><h3>${h}</h3><p>${p}</p></div><span class="ll">${ll}</span></div>`).join('');
$('#loc').innerHTML = `<g transform="translate(40,40) scale(.92)">${[...document.querySelectorAll('.chart .isl')].map((n) => n.outerHTML).join('')}${PIN.map(([x, y]) => `<circle class="dot" cx="${x}" cy="${y}" r="5"/>`).join('')}<g class="lp" id="lp"><circle class="h" r="12"/><circle r="8"/></g></g>`;
function locate(i) {
  $('#lp').style.transform = `translate(${PIN[i][0]}px,${PIN[i][1]}px)`;
  $('#loccap').innerHTML = `<span>${ROM[i]} · ${MAN[i][0].toUpperCase()}</span><span>${MAN[i][2]}</span>`;
  document.querySelectorAll('.mrow').forEach((r) => r.classList.toggle('on', +r.dataset.i === i));
}
locate(0);
document.querySelectorAll('.mrow').forEach((r) => { r.onmouseenter = r.onfocus = () => locate(+r.dataset.i); });
const mio = new IntersectionObserver((es) => es.forEach((e) => e.isIntersecting && locate(+e.target.dataset.i)), { rootMargin: '-45% 0px -45% 0px' });
document.querySelectorAll('.mrow').forEach((r) => mio.observe(r));
const wio = new IntersectionObserver(([e]) => $('#wa').classList.toggle('hide', e.isIntersecting), { threshold: 0.15 });
wio.observe($('#book'));

function drawPkgs() {
  $('#pkgs').innerHTML = CONFIG.packages.map((p, i) => `<div class="dos ${p.featured ? 'featured' : ''}"><span class="no">COMMISSION ${['I', 'II', 'III'][i]}${p.featured ? ' · MOST REQUESTED' : ''}</span>
  <h3>${p.name}</h3><p class="tag">${p.tag}</p><span class="from">FROM</span><div class="price">${fmtShort(p.base * Math.min(...CONFIG.season), S.cur)}</div><span class="from">${p.guestsIncluded} GUESTS · 3 DAYS · ALL-INCLUSIVE</span>
  <ul>${p.includes.map((x) => `<li>${x}</li>`).join('')}</ul><button class="btn ${p.featured ? 'light' : ''}" data-pick="${p.id}">Begin with ${p.name}</button></div>`).join('');
  document.querySelectorAll('[data-pick]').forEach((b) => b.onclick = () => { pickPkg(b.dataset.pick); S.step = S.date ? 2 : 0; render(); $('#book').scrollIntoView(); });
}
drawPkgs();
document.querySelectorAll('[data-consult]').forEach((a) => a.onclick = () => { S.step = 4; render(); });

function pickPkg(id) { S.packageId = id; const p = CONFIG.packages.find((x) => x.id === id); S.guests = Math.min(Math.max(S.guests, p.guestsIncluded), p.maxGuests); }

fetch('/api/availability').then((r) => r.json()).then((d) => { booked = new Set(d.booked || []); render(); }).catch(() => {});

function month(y, m) {
  const first = new Date(Date.UTC(y, m, 1)), days = new Date(Date.UTC(y, m + 1, 0)).getUTCDate(), off = (first.getUTCDay() + 6) % 7;
  const sel = S.date ? span(S.date) : [];
  let h = `<div class="cal"><b>${first.toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })}</b><div class="d">${['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((x) => `<span>${x}</span>`).join('')}${'<i></i>'.repeat(off)}`;
  for (let i = 1; i <= days; i++) {
    const d = iso(new Date(Date.UTC(y, m, i))), taken = booked.has(d), dis = d < iso(MIN) || span(d).some((x) => booked.has(x));
    const cls = [d === S.date ? 'sel' : sel.includes(d) ? 'in' : '', taken ? 'taken' : '', CONFIG.season[m] >= 1.15 ? 'peak' : ''].join(' ');
    h += `<button data-d="${d}" ${dis ? 'disabled' : ''} class="${cls}" aria-label="${d}${dis ? ' unavailable' : ''}">${i}</button>`;
  }
  return h + '</div></div>';
}

function render() {
  const w = $('#wizard'), p = CONFIG.packages.find((x) => x.id === S.packageId);
  if (S.done) { w.innerHTML = S.done; summary(); return; }
  let body = '';
  if (S.step === 0) {
    if (S.month == null) { const b = S.date ? new Date(S.date) : MIN; S.month = b.getUTCFullYear() * 12 + b.getUTCMonth(); }
    const y = Math.floor(S.month / 12), m = S.month % 12;
    body = `<h3>When will your guests arrive?</h3><div class="cal-h"><button data-mv="-1" aria-label="Previous month">‹</button><span class="muted">${S.date ? `<b style="color:var(--navy)">${long(S.date)}</b> to ${long(span(S.date)[2])}` : 'Choose your arrival day. We reserve three days.'}</span><button data-mv="1" aria-label="Next month">›</button></div>
    <div class="cals">${month(y, m)}${month(Math.floor((S.month + 1) / 12), (S.month + 1) % 12)}</div><p class="legend">Brass dot: high season · Struck-through: another wedding · Winter and spring rates are up to 15% lower</p>`;
  } else if (S.step === 1) {
    body = `<h3>Choose your commission</h3><div class="opts">${CONFIG.packages.map((x) => `<button class="opt ${x.id === S.packageId ? 'on' : ''}" data-pkg="${x.id}"><span class="chk">✓</span><span><b>${x.name}</b><small>${x.tag} · ${x.guestsIncluded} guests included, up to ${x.maxGuests}</small></span><span class="pr">${F(quote({ date: S.date, packageId: x.id, guests: x.guestsIncluded }).total)}</span></button>`).join('')}</div>`;
  } else if (S.step === 2) {
    body = `<h3>How many guests?</h3><div class="guests"><button data-g="-10" aria-label="Ten fewer">−</button><output>${S.guests}</output><button data-g="10" aria-label="Ten more">+</button></div>
    <input type="range" id="gr" min="10" max="${p.maxGuests}" step="5" value="${S.guests}" aria-label="Guests"><p class="muted">${p.guestsIncluded} guests are included in ${p.name}. Each additional guest is ${F(p.perGuest)} for all three days, up to ${p.maxGuests}.</p>`;
  } else if (S.step === 3) {
    body = `<h3>Add experiences</h3><div class="opts">${CONFIG.addons.map((a) => `<button class="opt ${S.addons.includes(a.id) ? 'on' : ''}" data-ad="${a.id}"><span class="chk">✓</span><span><b>${a.name}</b><small>${a.desc}</small></span><span class="pr">${F(a.price)}${a.unit === 'perGuest' ? '<small> / guest</small>' : ''}</span></button>`).join('')}</div>`;
  } else {
    body = `<h3>Your details</h3><form id="f" novalidate>
    <div class="row2"><div class="field"><label for="name">Your names</label><input id="name" name="name" autocomplete="name" value="${esc(S.name)}"></div>
    <div class="field"><label for="email">Email</label><input id="email" name="email" type="email" autocomplete="email" value="${esc(S.email)}"></div></div>
    <div class="row2"><div class="field"><label for="phone">Phone or WhatsApp</label><input id="phone" name="phone" type="tel" autocomplete="tel" value="${esc(S.phone)}"></div>
    <div class="field"><label for="country">Country of residence</label><select id="country" name="country">${['', 'United States', 'United Kingdom', 'Ireland', 'Australia', 'Other'].map((c) => `<option ${c === S.country ? 'selected' : ''} value="${c}">${c || 'Choose…'}</option>`).join('')}</select></div></div>
    <div class="field"><label for="notes">Your vision, or anything we should know <span class="muted">(optional)</span></label><textarea id="notes" name="notes" rows="3">${esc(S.notes)}</textarea></div>
    <p class="muted">Reserving costs nothing and holds your dates for 72 hours. Your details are confidential, and we will sign an NDA on request.</p></form>`;
  }
  const valid = S.name.trim().length > 1 && /\S+@\S+\.\S+/.test(S.email);
  const can = [!!S.date, !!S.packageId, true, true, valid][S.step];
  w.innerHTML = `<div class="progress">${STEPS.map((n, i) => `<button data-to="${i}" class="${i <= S.step ? 'on' : ''} ${i === S.step ? 'cur' : ''}" ${i > 0 && !S.date ? 'disabled' : ''}>${['I', 'II', 'III', 'IV', 'V'][i]}<span> · ${n}</span></button>`).join('')}</div>
  <div class="fade">${body}</div><div class="err" id="err"></div>
  <div class="nav-btns">${S.step ? '<button class="btn ghost" data-nav="-1">Back</button>' : '<span></span>'}
  ${S.step < 4 ? `<button class="btn" data-nav="1" ${can ? '' : 'disabled'}>Continue</button>` : `<span style="display:flex;gap:10px;flex-wrap:wrap"><button class="btn ghost" id="call" ${valid && !S.busy ? '' : 'disabled'}>Request a private call</button><button class="btn" id="go" ${valid && S.date && !S.busy ? '' : 'disabled'}>${S.busy ? 'Reserving…' : 'Reserve my dates'}</button></span>`}</div>`;
  bind(); summary(); save();
}

function summary() {
  const q = quote(S);
  $('#summary').innerHTML = `<select class="sum-cur" id="scur" aria-label="Currency">${CURRENCIES.map((c) => `<option ${c === S.cur ? 'selected' : ''}>${c}</option>`).join('')}</select><span class="label">YOUR PROGRAMME</span><h4>${S.date ? long(S.date) + ' to ' + long(span(S.date)[2]).replace(/^\w+, /, '') : 'Dates to be chosen'}</h4>
  <div class="sl"><span>Guests</span><span>${q.guests}</span></div>${q.lines.map((l) => `<div class="sl"><span>${l.label}</span><span>${F(l.amount)}</span></div>`).join('')}
  ${q.seasonMultiplier !== 1 && S.date ? `<div class="sl"><span class="muted">${q.seasonMultiplier > 1 ? 'High-season rate' : 'Off-season rate'} (×${q.seasonMultiplier})</span><span></span></div>` : ''}
  <div class="total"><span>INVESTMENT</span><span>${F(q.total)}</span></div><div class="dep"><span>30% to secure your dates</span><b>${F(q.deposit)}</b></div>
  ${''}<p class="muted" style="margin-top:14px">All-inclusive programme${S.cur !== 'EUR' ? ` · indicative ${S.cur}; invoiced as ${fmt(q.total)}` : ''}. Nothing is payable to reserve.</p>`;
}

document.addEventListener('change', (e) => { if (e.target.id === 'scur') { S.cur = e.target.value; $('#cur').value = S.cur; drawPkgs(); render(); } });
function bind() {
  const w = $('#wizard');
  w.querySelectorAll('[data-mv]').forEach((b) => b.onclick = () => { S.month = Math.max(MIN.getUTCFullYear() * 12 + MIN.getUTCMonth(), S.month + +b.dataset.mv); render(); });
  w.querySelectorAll('[data-d]').forEach((b) => b.onclick = () => { S.date = b.dataset.d; S.step = 1; render(); });
  w.querySelectorAll('[data-to]').forEach((b) => b.onclick = () => { S.step = +b.dataset.to; render(); });
  w.querySelectorAll('[data-pkg]').forEach((b) => b.onclick = () => { pickPkg(b.dataset.pkg); S.step = 2; render(); });
  w.querySelectorAll('[data-g]').forEach((b) => b.onclick = () => { const p = CONFIG.packages.find((x) => x.id === S.packageId); S.guests = Math.min(p.maxGuests, Math.max(10, S.guests + +b.dataset.g)); render(); });
  const gr = $('#gr'); if (gr) gr.oninput = () => { S.guests = +gr.value; w.querySelector('output').textContent = S.guests; summary(); save(); };
  w.querySelectorAll('[data-ad]').forEach((b) => b.onclick = () => { const id = b.dataset.ad; S.addons = S.addons.includes(id) ? S.addons.filter((x) => x !== id) : [...S.addons, id]; render(); });
  w.querySelectorAll('[data-nav]').forEach((b) => b.onclick = () => { S.step += +b.dataset.nav; render(); });
  const f = $('#f');
  if (f) {
    f.oninput = f.onchange = (e) => { S[e.target.name] = e.target.value; const v = S.name.trim().length > 1 && /\S+@\S+\.\S+/.test(S.email); $('#go').disabled = !v || !S.date; $('#call').disabled = !v; save(); };
    $('#email').onblur = () => { if (/\S+@\S+\.\S+/.test(S.email)) fetch('/api/lead', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(S) }).catch(() => {}); };
    $('#go').onclick = submit; $('#call').onclick = consult;
  }
}

const doneView = (title, text) => `<div class="fade"><span class="stage">RECEIVED</span><h3 style="margin-top:18px">${title}</h3><p style="font-size:18px">${text}</p><button class="btn ghost" id="again">Start again</button></div>`;
function finish(html) { S.done = html; S.busy = false; render(); $('#again').onclick = () => { try { localStorage.removeItem('cw2'); } catch {} location.reload(); }; }

async function consult() {
  S.busy = true;
  try { await fetch('/api/lead', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...S, source: 'consultation' }) }); } catch {}
  finish(doneView(`Thank you, ${esc(S.name)}.`, 'A principal will contact you personally within two hours to arrange a confidential call at a time that suits you. Your programme so far has been saved.'));
}

async function submit() {
  S.busy = true; render();
  try {
    const r = await fetch('/api/book', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(S) });
    const d = await r.json().catch(() => null);
    if (!d) return demo();
    if (!r.ok) throw new Error(d.error || 'Something went wrong');
    try { localStorage.removeItem('cw2'); } catch {}
    if (d.pay?.action) return postForm(d.pay);
    location.href = `/booking?id=${d.id}&k=${d.k}&new=1`;
  } catch (e) {
    if (e instanceof TypeError) return demo();
    S.busy = false; render(); $('#err').textContent = e.message;
    if (/taken/.test(e.message)) { booked.add(S.date); S.date = ''; S.step = 0; render(); }
  }
}
function demo() {
  const q = quote(S);
  finish(doneView(`Your dates are held, ${esc(S.name)}.`, `${long(S.date)} to ${long(span(S.date)[2])} are reserved for you for 72 hours. On the live site, a confirmation and your private booking page arrive by email, your principal calls within two hours, and ${F(q.deposit)} secures the dates by wire or card. <span class="muted">(This is a preview, so nothing was saved.)</span>`));
}

render();
