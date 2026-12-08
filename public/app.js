import { CONFIG, CURRENCIES, guessCurrency, quote, fmt, fmtShort, span } from './pricing.js';
import { connect, downloads, active } from './live.js';

const $ = (s) => document.querySelector(s);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const store = { get(k) { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} }, del(k) { try { localStorage.removeItem(k); } catch {} } };

const S = Object.assign({ step: 0, date: '', packageId: 'gozo', guests: 150, month: null, cur: guessCurrency(), agree: false }, store.get('cw4') || {}, { busy: false });
const save = () => store.set('cw4', { step: S.step, date: S.date, packageId: S.packageId, guests: S.guests, month: S.month, cur: S.cur });
let taken = new Set(), res = null, L = null, office = [];
const STEPS = ['Dates', 'Package and guests', 'Reserve'];
const MIN = new Date(Date.now() + CONFIG.leadDays * 864e5);
const iso = (d) => d.toISOString().slice(0, 10);
const day = (d, o = {}) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'long', year: 'numeric', ...o });
const range = (d) => { const [a, , c] = span(d); return new Date(a).getUTCMonth() === new Date(c).getUTCMonth() ? `${+a.slice(8)} to ${day(c)}` : `${day(a, { year: undefined })} to ${day(c)}`; };
const when = (ms) => new Date(ms).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const F = (n) => fmt(n, S.cur);
const pkg = (id) => CONFIG.packages.find((x) => x.id === id) || CONFIG.packages[0];
const newRef = () => 'CW-' + [...crypto.getRandomValues(new Uint8Array(6))].map((b) => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[b % 32]).join('');

// ───── static parts ─────
$('#yr').textContent = new Date().getFullYear();
addEventListener('scroll', () => $('#nav').classList.toggle('solid', scrollY > 40), { passive: true });
$('#cur').innerHTML = CURRENCIES.map((c) => `<option ${c === S.cur ? 'selected' : ''}>${c}</option>`).join('');
const setCur = (c) => { S.cur = c; $('#cur').value = c; drawPkgs(); render(); };
$('#cur').onchange = (e) => setCur(e.target.value);
document.addEventListener('change', (e) => { if (e.target.id === 'scur') setCur(e.target.value); });
$('#incl').innerHTML = CONFIG.included.map((x) => `<li>${esc(x)}</li>`).join('');

function drawPkgs() {
  $('#pkgs').innerHTML = CONFIG.packages.map((p) => `<div class="dos">
  <h3>${p.name}</h3><p class="g">${p.guestsIncluded} guests included, up to ${p.maxGuests}</p><div class="price">from ${fmtShort(p.base * Math.min(...CONFIG.season), S.cur)}</div>
  <ul>${p.includes.map((x) => `<li>${esc(x)}</li>`).join('')}</ul><button class="btn ghost" data-pick="${p.id}">Choose ${p.name}</button></div>`).join('');
  document.querySelectorAll('[data-pick]').forEach((b) => b.onclick = () => { pickPkg(b.dataset.pick); if (!res) S.step = S.date ? 1 : 0; render(); $('#book').scrollIntoView({ behavior: 'smooth' }); });
}
function pickPkg(id) { const p = pkg(id); S.packageId = p.id; S.guests = Math.min(Math.max(S.guests, p.guestsIncluded), p.maxGuests); }
drawPkgs();

// ───── availability & existing reservation ─────
fetch('/api/availability').then((r) => r.ok ? r.json() : null).then((d) => { if (d?.booked) { taken = new Set(d.booked); render(); } }).catch(() => {});
const local = store.get('cw_res');
if (local && active(local)) res = local; else store.del('cw_res');

connect().then(async (c) => {
  if (!c) return;
  L = c;
  c.watchTaken((set) => { taken = set; if (S.date && !res && span(S.date).some((x) => set.has(x))) { S.date = ''; S.step = 0; } render(); });
  const m = await c.mine();
  if (m) { res = m; store.set('cw_res', m); render(); }
  if (c.owner) { $('#office').hidden = false; c.watchAll((rows) => { office = rows; drawOffice(); }); }
}).catch(() => {});

// ───── calendar ─────
function month(y, m) {
  const first = new Date(Date.UTC(y, m, 1)), days = new Date(Date.UTC(y, m + 1, 0)).getUTCDate(), off = (first.getUTCDay() + 6) % 7;
  const sel = S.date ? span(S.date) : [];
  let h = `<div class="cal"><b>${first.toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })}</b><div class="d">${['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((x) => `<span>${x}</span>`).join('')}${'<i></i>'.repeat(off)}`;
  for (let i = 1; i <= days; i++) {
    const d = iso(new Date(Date.UTC(y, m, i))), dis = d < iso(MIN) || span(d).some((x) => taken.has(x));
    const cls = [d === S.date ? 'sel' : sel.includes(d) ? 'in' : '', taken.has(d) ? 'taken' : '', CONFIG.season[m] >= 1.15 ? 'peak' : ''].join(' ');
    h += `<button type="button" data-d="${d}" ${dis ? 'disabled' : ''} class="${cls}" aria-label="${day(d)}${dis ? ', unavailable' : ''}">${i}</button>`;
  }
  return h + '</div></div>';
}

// ───── booking panel ─────
function render() {
  const w = $('#wizard');
  if (res) { w.innerHTML = reservationView(); bindRes(); summary(); return; }
  const p = pkg(S.packageId);
  let body = '';
  if (S.step === 0) {
    if (S.month == null) { const b = S.date ? new Date(S.date) : MIN; S.month = b.getUTCFullYear() * 12 + b.getUTCMonth(); }
    const y = Math.floor(S.month / 12), m = S.month % 12;
    body = `<h3>Arrival day</h3><div class="cal-h"><button type="button" data-mv="-1" aria-label="Previous month">‹</button><span class="muted">${S.date ? `<b class="ink">${range(S.date)}</b>` : 'Your three days start on the day you choose.'}</span><button type="button" data-mv="1" aria-label="Next month">›</button></div>
    <div class="cals">${month(y, m)}${month(Math.floor((S.month + 1) / 12), (S.month + 1) % 12)}</div><p class="legend">Dot: summer rate. Struck through: reserved by someone else.</p>`;
  } else if (S.step === 1) {
    body = `<h3>Package and guests</h3><div class="opts">${CONFIG.packages.map((x) => `<button type="button" class="opt ${x.id === S.packageId ? 'on' : ''}" data-pkg="${x.id}"><span class="chk">✓</span><span><b>${x.name}</b><small>${x.guestsIncluded} guests included, up to ${x.maxGuests}</small></span><span class="pr">${F(quote({ date: S.date, packageId: x.id, guests: x.guestsIncluded }).total)}</span></button>`).join('')}</div>
    <div class="guests"><button type="button" data-g="-10" aria-label="Ten fewer guests">−</button><output>${S.guests}</output><button type="button" data-g="10" aria-label="Ten more guests">+</button><span class="muted">guests. Each extra guest ${F(p.perGuest)}</span></div>
    <input type="range" id="gr" min="10" max="${p.maxGuests}" step="5" value="${S.guests}" aria-label="Guests">`;
  } else {
    const q = quote(S);
    body = `<h3>Reserve</h3>
    <div class="sl"><span>Dates</span><span>${range(S.date)}</span></div><div class="sl"><span>Package</span><span>${p.name}, ${q.guests} guests</span></div>
    <div class="sl"><span>Total</span><span>${fmt(q.total)}</span></div><div class="sl"><span>Deposit (30%), by wire within ${CONFIG.holdHours} hours</span><span>${fmt(q.deposit)}</span></div>
    <div class="sl"><span>Balance, ${CONFIG.balanceDueDays} days before arrival</span><span>${fmt(q.total - q.deposit)}</span></div>
    <label class="agree"><input type="checkbox" id="agree" ${S.agree ? 'checked' : ''}> I accept the terms: the dates are held for ${CONFIG.holdHours} hours and released automatically if the deposit has not arrived.</label>`;
  }
  const can = [!!S.date, !!S.packageId, S.agree][S.step];
  w.innerHTML = `<div class="progress">${STEPS.map((n, i) => `<button type="button" data-to="${i}" class="${i <= S.step ? 'on' : ''} ${i === S.step ? 'cur' : ''}" ${i > 0 && !S.date ? 'disabled' : ''}>${i + 1}<span>. ${n}</span></button>`).join('')}</div>
  <div class="fade">${body}</div><div class="err" id="err" role="alert"></div>
  <div class="nav-btns">${S.step ? '<button type="button" class="btn ghost" data-nav="-1">Back</button>' : '<span></span>'}
  ${S.step < 2 ? `<button type="button" class="btn" data-nav="1" ${can ? '' : 'disabled'}>Continue</button>` : `<button type="button" class="btn" id="go" ${can && !S.busy ? '' : 'disabled'}>${S.busy ? 'Reserving…' : 'Reserve these dates'}</button>`}</div>`;
  bind(); summary(); save();
}

function summary() {
  const r = res, q = r ? r : quote(S), p = pkg(r ? r.packageId : S.packageId), d = r ? r.date : S.date;
  $('#summary').innerHTML = `<select class="sum-cur" id="scur" aria-label="Currency">${CURRENCIES.map((c) => `<option ${c === S.cur ? 'selected' : ''}>${c}</option>`).join('')}</select>
  <h4>${d ? range(d) : 'Your wedding'}</h4><div class="sl"><span>${p.name}, ${q.guests} guests</span><span></span></div>
  <div class="total"><span>Total</span><span>${F(q.total)}</span></div><div class="dep"><span>Deposit (30%)</span><b>${F(q.deposit)}</b></div>
  <p class="muted" style="margin-top:14px">All-inclusive, VAT included.${S.cur !== 'EUR' ? ` Invoiced in euro: ${fmt(q.total)}.` : ''}</p>`;
}

function bind() {
  const w = $('#wizard');
  w.querySelectorAll('[data-mv]').forEach((b) => b.onclick = () => { S.month = Math.max(MIN.getUTCFullYear() * 12 + MIN.getUTCMonth(), S.month + +b.dataset.mv); render(); });
  w.querySelectorAll('[data-d]').forEach((b) => b.onclick = () => { S.date = b.dataset.d; S.step = 1; render(); });
  w.querySelectorAll('[data-to]').forEach((b) => b.onclick = () => { S.step = +b.dataset.to; render(); });
  w.querySelectorAll('[data-pkg]').forEach((b) => b.onclick = () => { pickPkg(b.dataset.pkg); render(); });
  w.querySelectorAll('[data-g]').forEach((b) => b.onclick = () => { S.guests = Math.min(pkg(S.packageId).maxGuests, Math.max(10, S.guests + +b.dataset.g)); render(); });
  const gr = $('#gr'); if (gr) gr.oninput = () => { S.guests = +gr.value; w.querySelector('output').textContent = S.guests; summary(); save(); };
  w.querySelectorAll('[data-nav]').forEach((b) => b.onclick = () => { S.step += +b.dataset.nav; render(); });
  const ag = $('#agree'); if (ag) ag.onchange = () => { S.agree = ag.checked; $('#go').disabled = !S.agree; };
  const go = $('#go'); if (go) go.onclick = reserve;
}

async function reserve() {
  if (S.busy) return;
  const q = quote(S);
  if (!S.date || span(S.date).some((x) => taken.has(x))) { S.step = 0; S.date = ''; render(); $('#err').textContent = 'Those dates have just been reserved. Please choose others.'; return; }
  S.busy = true; render();
  const r = { ref: newRef(), date: S.date, packageId: q.packageId, guests: q.guests, total: q.total, deposit: q.deposit, until: Date.now() + CONFIG.holdHours * 3600e3 };
  try {
    if (L) { Object.assign(r, await L.reserve(r)); }
    else {
      const resp = await fetch('/api/book', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ date: r.date, packageId: r.packageId, guests: r.guests }) });
      const d = await resp.json().catch(() => null);
      if (!d) throw Object.assign(new Error(), { code: 'offline' });
      if (!resp.ok) throw Object.assign(new Error(d.error), { code: resp.status === 409 ? 'taken' : 'server' });
      Object.assign(r, { ref: d.id, k: d.k, status: 'held' });
    }
  } catch (e) {
    S.busy = false;
    if (e.code === 'taken') { taken.add(S.date); S.date = ''; S.step = 0; render(); $('#err').textContent = 'Those dates have just been reserved. Please choose others.'; return; }
    if (e.code === 'timeout' || e.code === 'server') { render(); $('#err').textContent = 'The reservation did not go through. Please try again.'; return; }
    r.status = 'unsaved'; // no shared storage in this view: still issue the invoice
  }
  S.busy = false; res = r; store.set('cw_res', r); render(); $('#book').scrollIntoView({ behavior: 'smooth' });
}

function reservationView() {
  const r = res, p = pkg(r.packageId), b = CONFIG.bank;
  const state = r.status === 'confirmed' ? '<span class="stage ok">Confirmed</span>' : r.status === 'unsaved' ? '<span class="stage">Pending deposit</span>' : `<span class="stage">Held until ${when(r.until)}</span>`;
  const note = r.status === 'confirmed' ? 'Your deposit has been received and the dates are yours.'
    : r.status === 'unsaved' ? 'This view cannot hold dates. They are reserved for you when the deposit arrives, if they are still free.'
    : `If the deposit has not arrived by ${when(r.until)}, the dates are released automatically.`;
  const row = (k, v, copy) => `<div class="sl"><span>${k}</span><span>${esc(v)}${copy ? ` <button type="button" class="copy" data-copy="${esc(v)}">Copy</button>` : ''}</span></div>`;
  return `<div class="fade">${state}<h3 style="margin-top:16px">${esc(range(r.date))}</h3><p>${p.name} package, ${r.guests} guests. Reference <b>${esc(r.ref)}</b>.</p><p class="muted">${note}</p>
  ${r.status === 'confirmed' ? '' : `<h4 class="sub">Deposit by wire transfer</h4>${row('Amount', fmt(r.deposit), true)}${row('Beneficiary', b.name)}${row('IBAN', b.iban, true)}${row('BIC', b.bic, true)}${row('Bank', b.bankName)}${row('Reference', r.ref, true)}`}
  <div class="nav-btns"><button type="button" class="btn" id="inv">Download invoice (PDF)</button>${r.status === 'confirmed' ? '' : '<button type="button" class="btn ghost" id="rel">Release these dates</button>'}</div>
  <div class="err" id="err" role="alert"></div></div>`;
}

function bindRes() {
  document.querySelectorAll('[data-copy]').forEach((b) => b.onclick = async () => { try { await navigator.clipboard.writeText(b.dataset.copy); b.textContent = 'Copied'; } catch { b.textContent = 'Select and copy'; } });
  $('#inv').onclick = () => invoice(res).catch(() => { $('#err').textContent = 'The invoice could not be created. Please try again.'; });
  const rel = $('#rel');
  if (rel) rel.onclick = async () => {
    if (rel.dataset.sure !== '1') { rel.dataset.sure = '1'; rel.textContent = 'Click again to release'; return; }
    try { if (L && res.status === 'held') await L.release(); } catch { $('#err').textContent = 'Could not release the dates. Please try again.'; return; }
    res = null; store.del('cw_res'); S.step = 0; S.agree = false; render();
  };
}

// ───── PDF invoice ─────
let jspdf;
const script = (src) => new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = () => (window.jspdf?.jsPDF ? ok(window.jspdf.jsPDF) : no()); s.onerror = no; document.head.appendChild(s); });
const loadPdf = () => jspdf || (jspdf = script('vendor/jspdf.umd.min.js').catch(() => script('https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js')).catch((e) => { jspdf = null; throw e; }));
const eur = (n) => 'EUR ' + Math.round(n).toLocaleString('en-US');
async function invoice(r) {
  const jsPDF = await loadPdf(), doc = new jsPDF({ unit: 'pt', format: 'a4' }), p = pkg(r.packageId), b = CONFIG.bank, X = 56;
  let y = 70;
  const line = (t, size = 11, style = 'normal', gap = 18) => { doc.setFont('helvetica', style); doc.setFontSize(size); doc.text(String(t), X, y); y += gap; };
  const pair = (k, v) => { doc.setFont('helvetica', 'normal'); doc.setFontSize(11); doc.text(k, X, y); doc.text(String(v), 539, y, { align: 'right' }); y += 18; };
  doc.setFillColor(11, 29, 58); doc.rect(0, 0, 595, 8, 'F');
  line('Complete Weddings', 22, 'bold', 20); line('Malta', 11, 'normal', 34);
  line(r.status === 'confirmed' ? 'Booking confirmation' : 'Deposit invoice', 16, 'bold', 22);
  line(`Reference ${r.ref}   ·   Issued ${new Date().toLocaleDateString('en-GB')}`, 10, 'normal', 30);
  pair('Arrival', day(r.date, { weekday: 'long' })); pair('Departure', day(span(r.date)[2], { weekday: 'long' }));
  pair('Package', `${p.name}, all-inclusive, 3 days`); pair('Guests', r.guests); y += 8;
  doc.setDrawColor(200); doc.line(X, y, 539, y); y += 22;
  pair('Total (VAT included)', eur(r.total)); pair('Deposit, 30%', eur(r.deposit)); pair(`Balance, due ${CONFIG.balanceDueDays} days before arrival`, eur(r.total - r.deposit)); y += 10;
  if (r.status !== 'confirmed') {
    line('Pay the deposit by wire transfer', 12, 'bold', 20);
    pair('Beneficiary', b.name); pair('IBAN', b.iban); pair('BIC', b.bic); pair('Bank', b.bankName); pair('Payment reference', r.ref);
    y += 8; line(r.until && r.status === 'held' ? `Dates held until ${when(r.until)}. They are released automatically if the deposit has not arrived.` : 'Dates are secured when the deposit arrives, if they are still free.', 9, 'normal', 26);
  }
  line('Included', 12, 'bold', 18);
  for (const i of [...CONFIG.included, ...p.includes]) line('–  ' + i, 10, 'normal', 15);
  y = 800; line(`Complete Weddings, Malta  ·  ${CONFIG.email}`, 9, 'normal', 0);
  const blob = doc.output('blob'), filename = `Complete-Weddings-${r.ref}.pdf`;
  const dl = await downloads();
  if (dl) { try { await dl.save({ filename, data: blob }); return; } catch (e) { if (e?.code === 'declined' || e?.name === 'AbortError') return; } }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = filename; document.body.appendChild(a); a.click(); a.remove();
}

// ───── owner back office ─────
function drawOffice() {
  const now = Date.now();
  const rows = [...office].sort((a, b) => String(a.date).localeCompare(String(b.date)));
  const st = (h) => h.status === 'confirmed' ? 'Confirmed' : active(h, now) ? `Held until ${when(h.until)}` : 'Expired';
  $('#officeBody').innerHTML = rows.length ? `<table class="stack"><thead><tr><th>Reference</th><th>Dates</th><th>Package</th><th>Total</th><th>Deposit</th><th>Status</th><th></th></tr></thead><tbody>${rows.map((h) => `<tr>
    <td>${esc(h.ref)}</td><td>${h.date ? esc(range(h.date)) : ''}</td><td>${esc(pkg(h.packageId).name)}, ${esc(h.guests)}</td><td class="n">${esc(fmt(+h.total || 0))}</td><td class="n">${esc(fmt(+h.deposit || 0))}</td><td>${esc(st(h))}</td>
    <td>${h.status !== 'confirmed' ? `<button type="button" class="btn sm" data-ok="${esc(h.id)}">Deposit received</button>` : ''} <button type="button" class="btn ghost sm" data-rm="${esc(h.id)}">Release</button></td></tr>`).join('')}</tbody></table>` : '<p class="muted">No reservations yet.</p>';
  document.querySelectorAll('[data-ok]').forEach((b) => b.onclick = async () => { const h = office.find((x) => x.id === b.dataset.ok); const { id, ...data } = h; b.disabled = true; try { await L.confirm(id, data); } catch { b.disabled = false; b.textContent = 'Try again'; } });
  document.querySelectorAll('[data-rm]').forEach((b) => b.onclick = async () => { if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = 'Click to confirm'; return; } b.disabled = true; try { await L.releaseFor(b.dataset.rm); } catch { b.disabled = false; b.textContent = 'Try again'; } });
}

render();
// expire a held reservation in the open page without a reload
setInterval(() => { if (res && res.status === 'held' && !active(res)) { res = null; store.del('cw_res'); render(); } }, 60000);
