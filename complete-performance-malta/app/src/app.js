// Complete Performance iOS app. Prices come from the same catalogue as the website;
// the server re-prices every order. Payments open the secure myPOS page in an
// in-app browser, which hands back to the app through completeperformance:// links.
import { Capacitor } from '@capacitor/core';
import { App } from '@capacitor/app';
import { Browser } from '@capacitor/browser';
import { Share } from '@capacitor/share';
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics';
import { Preferences } from '@capacitor/preferences';
import { SplashScreen } from '@capacitor/splash-screen';
import { StatusBar, Style } from '@capacitor/status-bar';
import { SERVICES, PLANS, MAX_CARS, planPrice, findService, findPlan } from '../../lib/catalogue.mjs';
import { BUSINESS } from '../../lib/business.mjs';

const API = __API__;               // set at build time, e.g. https://www.completeperformance.mt
const native = Capacitor.isNativePlatform();
const $ = s => document.querySelector(s);
const eur = n => '€' + Number(n).toLocaleString('en-GB');
const dateLabel = iso => new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };

const buzz = (kind = 'light') => {
  if (!native) return;
  if (kind === 'success') Haptics.notification({ type: NotificationType.Success }).catch(() => {});
  else Haptics.impact({ style: kind === 'medium' ? ImpactStyle.Medium : ImpactStyle.Light }).catch(() => {});
};
let toastTimer;
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => (t.hidden = true), 3200); }

async function api(path, body) {
  const res = await fetch(API + path, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {});
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || 'Something went wrong. Please try again.'), { status: res.status, data });
  return data;
}
const offlineMsg = e => (e instanceof TypeError ? 'You’re offline. Check your connection and try again.' : e.message);
const openWeb = url => (native ? Browser.open({ url, presentationStyle: 'popover', toolbarColor: '#0c0c0c' }) : window.open(url, '_blank'));

// ---------- Tabs ----------
function go(view) {
  document.querySelectorAll('.view').forEach(v => (v.hidden = v.dataset.view !== view));
  document.querySelectorAll('.tabs button').forEach(b => (b.getAttribute('data-tab') === view ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current')));
  window.scrollTo(0, 0);
  if (view === 'card') loadCard();
}
document.querySelectorAll('[data-tab]').forEach(b => b.addEventListener('click', () => { buzz(); go(b.dataset.tab); }));
document.querySelectorAll('[data-go]').forEach(b => b.addEventListener('click', () => go(b.dataset.go)));

// ---------- Membership configurator ----------
const st = { cars: 1, billing: 'month', invite: null };
function seg(host, items, key) {
  for (const [v, label] of items) {
    host.append(el('button', { type: 'button', textContent: label, role: 'radio', onclick: () => { buzz(); st[key] = key === 'cars' ? Number(v) : v; renderPlans(); } }, ));
    host.lastChild.dataset.v = v;
  }
}
seg($('#cars'), Array.from({ length: MAX_CARS }, (_, i) => [i + 1, String(i + 1)]), 'cars');
seg($('#billing'), [['month', 'Monthly'], ['year', 'Annual · 2 free']], 'billing');

function renderPlans() {
  document.querySelectorAll('#cars button').forEach(b => b.setAttribute('aria-checked', Number(b.dataset.v) === st.cars));
  document.querySelectorAll('#billing button').forEach(b => b.setAttribute('aria-checked', b.dataset.v === st.billing));
  $('#invited').hidden = !st.invite;
  const host = $('#plans');
  host.replaceChildren();
  for (const p of PLANS) {
    const x = planPrice(p, { cars: st.cars, billing: st.billing, invited: Boolean(st.invite) });
    const yr = st.billing === 'year';
    const cars = `${st.cars} car${st.cars > 1 ? 's' : ''}`;
    let sub = yr ? `${cars} · ${eur(x.monthly)} a month` : `${cars} · billed monthly`;
    if (st.invite) sub += ` · first payment ${eur(x.charge)}`;
    const list = el('ul');
    for (const [id, n] of Object.entries(x.includes)) {
      const name = findService(id).name.toLowerCase();
      list.append(el('li', { textContent: `${n} ${name}${n > 1 && id !== 'diagnostics' ? 's' : ''} a month` }));
    }
    host.append(el('article', { className: 'plan' + (p.featured ? ' feat' : '') },
      el('h2', { textContent: p.name }),
      el('p', { className: 'price' }, eur(yr ? x.recurring : x.monthly), el('small', { textContent: yr ? '/ year' : '/ month' })),
      el('p', { className: 'sub', textContent: sub }),
      list,
      el('button', { className: 'btn block ' + (p.featured ? 'gold' : 'line'), textContent: `Join · ${eur(x.charge)}`, onclick: () => join(p) })));
  }
}
function join(plan) {
  buzz('medium');
  const q = new URLSearchParams({ plan: plan.id, cars: st.cars, billing: st.billing });
  if (st.invite) q.set('invite', st.invite);
  openWeb(`${API}/api/pay?${q}`);
}

// ---------- Single visits ----------
for (const s of SERVICES) {
  const tag = s.from ? [`from ${eur(s.from)}`, `${eur(s.payNow)} deposit`] : s.kind === 'deposit' ? [eur(s.payNow), 'deposit'] : [eur(s.payNow), ''];
  $('#services').append(el('li', {},
    el('div', {}, el('h3', { textContent: s.name }), el('p', { textContent: s.blurb })),
    el('div', { className: 'tag' }, tag[0], el('small', { textContent: tag[1] })),
    el('span'),
    el('button', { className: 'btn line sm', textContent: 'Book', onclick: () => bookService(s) })));
}

// ---------- Bottom sheet day picker ----------
let sheetAction = null;
function openSheet({ title, sub, days, goLabel, onGo, note = '' }) {
  $('#sh-title').textContent = title;
  $('#sh-sub').textContent = sub;
  $('#sh-note').textContent = note;
  $('#sh-error').hidden = true;
  const host = $('#sh-days');
  host.replaceChildren();
  host.hidden = !days;
  let chosen = null;
  const goBtn = $('#sh-go');
  goBtn.textContent = days ? 'Choose a day' : goLabel;
  goBtn.disabled = Boolean(days);
  for (const d of days || []) {
    const [wd, dd, mon] = d.label.split(' ');
    const b = el('button', { className: 'day', type: 'button', disabled: d.full, role: 'radio' }, wd, el('b', { textContent: `${dd} ${mon}` }));
    if (d.full) b.append(el('small', { textContent: 'Full' }));
    b.setAttribute('aria-checked', 'false');
    b.onclick = () => { buzz(); host.querySelectorAll('.day').forEach(x => x.setAttribute('aria-checked', x === b)); chosen = d.date; goBtn.disabled = false; goBtn.textContent = goLabel; };
    host.append(b);
  }
  sheetAction = async () => {
    goBtn.disabled = true;
    try { await onGo(chosen); } catch (e) { $('#sh-error').textContent = offlineMsg(e); $('#sh-error').hidden = false; goBtn.disabled = false; }
  };
  $('#scrim').hidden = $('#sheet').hidden = false;
}
const closeSheet = () => { $('#scrim').hidden = $('#sheet').hidden = true; };
$('#sh-go').onclick = () => sheetAction?.();
$('#sh-close').onclick = closeSheet;
$('#scrim').onclick = closeSheet;

async function bookService(s) {
  buzz();
  try {
    const { days } = await api(`/api/availability?service=${s.id}`);
    openSheet({
      title: s.name,
      sub: s.from ? `From ${eur(s.from)}. ${eur(s.payNow)} deposit now.` : s.kind === 'deposit' ? `${eur(s.payNow)} deposit, balance on collection.` : `${eur(s.payNow)}, paid now.`,
      days, goLabel: `Pay ${eur(s.payNow)}`, note: 'Secure card payment by myPOS. No account needed.',
      onGo: async day => { closeSheet(); openWeb(`${API}/api/pay?${new URLSearchParams({ service: s.id, day })}`); },
    });
  } catch (e) { toast(offlineMsg(e)); }
}

// ---------- Membership card ----------
const TOKEN_RE = /^[A-F0-9]{12}\.[A-Za-z0-9_-]{22}$/;
const store = {
  get: async () => (await Preferences.get({ key: 'member' })).value,
  set: v => Preferences.set({ key: 'member', value: v }),
  clear: () => Preferences.remove({ key: 'member' }),
};
let welcome = false;
let pollUntil = 0;

async function loadCard() {
  const m = await store.get();
  $('#signout').hidden = !m;
  $('#card-empty').hidden = Boolean(m);
  if (!m) { $('#card').hidden = $('#card-pending').hidden = true; return; }
  try {
    const v = await api(`/api/member?m=${encodeURIComponent(m)}`);
    renderCard(m, v);
  } catch (e) {
    if (e.status === 404 && e.data?.error === 'pending' && Date.now() < pollUntil) {
      $('#card').hidden = true; $('#card-pending').hidden = false;
      setTimeout(loadCard, 2500);
    } else if (e.status === 404 || e.status === 410) {
      await store.clear(); toast(e.status === 410 ? 'This membership was deleted.' : 'Membership link not recognised.'); loadCard();
    } else toast(offlineMsg(e));
  }
}

function renderCard(m, v) {
  $('#card-pending').hidden = true; $('#card').hidden = false; $('#card-empty').hidden = true;
  $('#welcome').hidden = !welcome;
  const statusText = { active: 'Active member', cancelled: 'Cancelled · active until ' + dateLabel(v.renews), past_due: 'Payment due', ended: 'Ended' }[v.status] || v.status;
  $('#m-status').textContent = statusText;
  $('#m-plan').textContent = v.plan.name;
  const cars = `${v.cars} car${v.cars > 1 ? 's' : ''}`;
  $('#m-meta').textContent = `${cars} · ${eur(v.recurring)} / ${v.billing === 'year' ? 'year' : 'month'}` + (v.status === 'active' ? ` · renews ${dateLabel(v.renews)}` : '') + (v.cardLast4 ? ` · •••• ${v.cardLast4}` : '');
  $('#m-name').textContent = v.name;

  const credits = $('#m-credits');
  credits.replaceChildren();
  for (const c of v.credits) {
    const left = c.left > c.of ? `${c.left} left · ${c.left - c.of} bonus` : `${c.left} of ${c.of} left`;
    const usable = c.left > 0 && (v.status === 'active' || v.status === 'cancelled');
    credits.append(el('li', {}, el('div', {}, el('b', { textContent: c.name }), el('small', { textContent: left })),
      el('button', { className: 'btn line sm', textContent: 'Book', disabled: !usable, onclick: () => bookCredit(m, v, c) })));
  }
  const ups = $('#m-bookings');
  ups.replaceChildren();
  for (const b of v.bookings) ups.append(el('li', {}, el('span', { textContent: b.label }), el('b', { textContent: b.service })));
  $('#m-up-h').hidden = ups.hidden = !v.bookings.length;

  $('#m-invite').hidden = !v.invite;
  $('#m-referrals').textContent = v.referrals ? `${v.referrals} friend${v.referrals > 1 ? 's' : ''} joined.` : '';
  $('#share').onclick = async () => {
    buzz();
    const text = 'Join me at Complete Performance. Your first month is half price.';
    if (native) await Share.share({ title: 'Complete Performance', text, url: v.invite, dialogTitle: 'Invite a friend' }).catch(() => {});
    else if (navigator.share) navigator.share({ text, url: v.invite }).catch(() => {});
    else toast(v.invite);
  };
  $('#cancel').hidden = !(v.status === 'active' || v.status === 'past_due');
  $('#cancel').onclick = () => openSheet({
    title: 'Cancel membership?', sub: v.status === 'active' ? `No further charges. You keep your services until ${dateLabel(v.renews)}.` : 'Your membership ends now.',
    goLabel: 'Cancel membership', onGo: async () => { const nv = await api('/api/member/cancel', { m }); closeSheet(); buzz('success'); renderCard(m, nv); toast('Cancelled. No further charges.'); },
  });
  $('#delete').onclick = () => openSheet({
    title: 'Delete account?', sub: 'This stops billing immediately, cancels upcoming bookings and erases your details. Included services left this month are lost. This can’t be undone.',
    goLabel: 'Delete permanently', onGo: async () => { await api('/api/member/delete', { m }); await store.clear(); closeSheet(); buzz('success'); toast('Your account and data were deleted.'); welcome = false; loadCard(); },
  });
}

async function bookCredit(m, v, c) {
  buzz();
  try {
    const { days } = await api(`/api/availability?service=${c.id}`);
    openSheet({
      title: c.name, sub: `Included in ${v.plan.name}. Drop-off at 8:00.`, days, goLabel: 'Confirm booking',
      onGo: async day => { const nv = await api('/api/member/book', { m, service: c.id, day }); closeSheet(); buzz('success'); renderCard(m, nv); toast(`Booked: ${c.name}.`); },
    });
  } catch (e) { toast(offlineMsg(e)); }
}

async function useMemberToken(token, isWelcome = false) {
  if (!TOKEN_RE.test(token)) return false;
  await store.set(token);
  welcome = isWelcome;
  pollUntil = Date.now() + 60_000;
  go('card');
  return true;
}

$('#link-form').addEventListener('submit', async e => {
  e.preventDefault();
  let token = '';
  try { token = new URL($('#link-input').value.trim()).searchParams.get('m') || ''; } catch { token = $('#link-input').value.trim(); }
  const ok = await useMemberToken(token);
  $('#link-error').textContent = 'That doesn’t look like a membership link.';
  $('#link-error').hidden = ok;
});
$('#signout').addEventListener('click', async e => { e.preventDefault(); await store.clear(); toast('Removed from this iPhone. Your membership continues.'); go('plans'); });

// ---------- Contact ----------
$('#i-phone').textContent = BUSINESS.phoneDisplay; $('#i-phone').href = `tel:${BUSINESS.phoneIntl}`;
$('#i-email').textContent = BUSINESS.email; $('#i-email').href = `mailto:${BUSINESS.email}`;
$('#i-map').textContent = [BUSINESS.street, BUSINESS.town].filter(Boolean).join(', ');
$('#i-map').href = `https://maps.apple.com/?ll=${BUSINESS.geo.lat},${BUSINESS.geo.lng}&q=${encodeURIComponent(BUSINESS.name)}`;
$('#i-hours').textContent = BUSINESS.hours.map(h => `${h.days} ${h.opens}–${h.closes}`).join(' · ');
document.querySelectorAll('[data-web]').forEach(a => a.addEventListener('click', e => { e.preventDefault(); openWeb(API + a.dataset.web); }));
document.querySelectorAll('[data-call]').forEach(a => a.addEventListener('click', e => { e.preventDefault(); location.href = `tel:${BUSINESS.phoneIntl}`; }));

// ---------- Links back from payment / invites ----------
//   completeperformance://member?m=…&welcome=1   paid membership
//   completeperformance://paid?service=…&day=…    paid booking
//   completeperformance://cancelled               payment not completed
//   https://…/?invite=…  or  completeperformance://invite?invite=…
async function handleUrl(raw) {
  let u;
  try { u = new URL(raw); } catch { return; }
  const kind = u.protocol === 'completeperformance:' ? u.host : '';
  const q = u.searchParams;
  if (native) Browser.close().catch(() => {});
  if (q.get('invite')) { st.invite = q.get('invite'); try { st.invite = (await api(`/api/invite?invite=${encodeURIComponent(st.invite)}`)).valid ? st.invite : null; } catch {} renderPlans(); go('plans'); return; }
  if (kind === 'member' || q.get('m')) { await useMemberToken(q.get('m') || '', q.get('welcome') === '1'); if (q.get('welcome')) buzz('success'); return; }
  if (kind === 'paid') {
    buzz('success');
    openSheet({ title: 'Confirmed', sub: `${q.get('service') || 'Your booking'}${q.get('day') ? ', ' + q.get('day') : ''}. Drop-off at 8:00. Receipt sent by email.`, goLabel: 'Done', onGo: async () => closeSheet() });
    return;
  }
  if (kind === 'cancelled') toast('Payment not completed. No charge was made.');
}

async function start() {
  renderPlans();
  if (native) {
    StatusBar.setStyle({ style: Style.Dark }).catch(() => {});
    App.addListener('appUrlOpen', ({ url }) => handleUrl(url));
    const launch = await App.getLaunchUrl().catch(() => null);
    if (launch?.url) await handleUrl(launch.url);
    App.addListener('resume', () => { if (!$('#v-card').hidden) loadCard(); });
    SplashScreen.hide().catch(() => {});
  } else {
    const q = new URLSearchParams(location.search);
    if (q.get('tab')) go(q.get('tab'));
    if (q.get('invite')) handleUrl(location.href);
  }
  if (await store.get()) $('#signout').hidden = false;
}
start();
