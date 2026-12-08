// The trip consultant: the first thing a visitor uses.
// It asks what the group needs, recommends one trip with reasons and a price,
// and hands the finished plan to the booking form. Rules only, no AI service,
// so it is instant, works offline and always quotes the real price.
import { CONFIG, EXPERIENCES, FOCUS, VESSELS, EXTRAS, quote, addDays, todayISO, fmtEUR } from './catalog.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const KEY = 'ch_consult_v1';
const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || null; } catch { return null; } };
const keep = (v) => { try { localStorage.setItem(KEY, JSON.stringify(v)); } catch {} };

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const WORDNUM = { two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, couple: 2, pair: 2 };

// Questions, in order. Each answer writes into `a`.
const Q = [
  { id: 'guests', ask: 'How many of you are coming, including you?', opts: [
    { v: 2, t: 'Two of us' }, { v: 4, t: '3 to 5' }, { v: 6, t: '6 to 8' }, { v: 10, t: '9 to 12' }] },
  { id: 'occasion', ask: 'What is the trip for?', opts: [
    { v: 'o-friends', t: 'Time with friends' }, { v: 'o-offsite', t: 'Leadership offsite' }, { v: 'o-deal', t: 'Celebrating a deal' }, { v: 'o-birthday', t: 'A birthday or milestone' }, { v: '', t: 'No particular reason' }] },
  { id: 'nights', ask: 'How much time can you give it?', opts: [
    { v: 1, t: 'One night' }, { v: 2, t: 'Two nights' }, { v: 3, t: 'Three nights' }, { v: 4, t: 'Four nights' }] },
  { id: 'focus', ask: 'What do you most want to do at sea?', opts: Object.values(FOCUS).map((f) => ({ v: f.id, t: f.id === 'mixed' ? 'A bit of everything, or not everyone dives' : f.name })) },
  { id: 'feel', ask: 'How should the time on the water feel?', opts: [
    { v: 'fast', t: 'Fast and simple: straight to the best sites' }, { v: 'space', t: 'Room to spread out, with lunch cooked on board' }, { v: 'all', t: 'Nothing held back' }] },
  { id: 'needs', ask: 'Anything I should arrange? Choose any that apply.', multi: true, opts: [
    { v: 'fbo', t: 'We are flying in privately' }, { v: 'security', t: 'Someone needs security' }, { v: 'photo', t: 'We want it filmed' }, { v: 'chef', t: 'One really special dinner' }] },
  { id: 'when', ask: 'Roughly when?', opts: [
    { v: 'soon', t: 'In the next few weeks' }, { v: 'mid', t: 'In one to three months' }, { v: 'late', t: 'Later in the year' }, { v: 'any', t: 'We are flexible' }] },
];

// Read a free-text description and fill in what it answers.
export function parse(text) {
  const t = ` ${String(text || '').toLowerCase()} `, a = {};
  const n = t.match(/\b(\d{1,2})\s*(?:of us|people|guests|friends|pax|guys|execs|executives|colleagues|couples?)\b/) || t.match(/\b(?:group of|party of|team of|us)\s*(\d{1,2})\b/);
  if (n) a.guests = +n[1];
  else for (const [w, v] of Object.entries(WORDNUM)) if (new RegExp(`\\b${w}\\s+(of us|people|guests|friends)\\b`).test(t)) { a.guests = v; break; }
  if (a.guests && /\bcouples?\b/.test(t) && n && /couples?/.test(n[0])) a.guests *= 2;
  if (/\b(my wife|my husband|my partner|the two of us|both of us)\b/.test(t) && !a.guests) a.guests = 2;
  const nn = t.match(/\b(\d)\s*nights?\b/) || t.match(/\b(one|two|three|four)\s+nights?\b/);
  if (nn) a.nights = +nn[1] || WORDNUM[nn[1]] || 1;
  else if (/\b(overnight|one night|a night)\b/.test(t)) a.nights = 1;
  else if (/\blong weekend\b/.test(t)) a.nights = 3;
  else if (/\bweekend\b/.test(t)) a.nights = 2;
  if (/birthday|\b\d0th\b|anniversary|milestone|retire/.test(t)) a.occasion = 'o-birthday';
  else if (/offsite|off-site|leadership|board|exec|team|strategy|retreat/.test(t)) a.occasion = 'o-offsite';
  else if (/deal|exit|ipo|closing|acquisition|raise|round|celebrat/.test(t)) a.occasion = 'o-deal';
  else if (/friends|mates|lads|guys|buddies/.test(t)) a.occasion = 'o-friends';
  const f = [/spear|freediv/.test(t) && 'spear', /scuba|wreck|dive|diving/.test(t) && 'scuba', /tuna|(?<!spear)fishing|marlin|big.?game|\bcatch\b/.test(t) && 'biggame'].filter(Boolean);
  if (f.length === 1) a.focus = f[0]; else if (f.length > 1 || /everything|mix|non.?div|don.t dive/.test(t)) a.focus = 'mixed';
  if (/superyacht|no expense|money no object|nothing held back|best of everything|go big/.test(t)) a.feel = 'all';
  else if (/\byacht\b|space|relax|comfort/.test(t)) a.feel = 'space';
  const needs = [/\bjet\b|private plane|privately|fly(?:ing)? private|\bfbo\b|g650|gulfstream|falcon/.test(t) && 'fbo', /security|protection|bodyguard|discreet|discretion|privacy/.test(t) && 'security', /film|video|photo/.test(t) && 'photo', /chef|michelin|dinner/.test(t) && 'chef'].filter(Boolean);
  if (needs.length) a.needs = needs;
  const mo = MONTHS.findIndex((m) => t.includes(m) || t.includes(` ${m.slice(0, 3)} `));
  if (mo >= 0) a.month = mo + 1;
  else if (/next week|asap|soon|this month/.test(t)) a.when = 'soon';
  return a;
}

// Turn answers into one recommended plan, with the reasons.
export function recommend(a) {
  const g = Math.max(2, Math.min(12, a.guests || 4)), n = a.nights || 2, why = [];
  let trip;
  if (n >= 3 && g >= 6) trip = 'villa';
  else if (n >= 2 && g >= 4) trip = 'gozo';
  else if (g <= 8 && n <= 2) trip = 'harbour';
  else trip = g >= 6 ? 'villa' : 'gozo';
  if (a.occasion === 'o-offsite' && g >= 6 && n >= 3) trip = 'villa';
  const x = EXPERIENCES[trip];
  const nights = Math.max(x.minNights, Math.min(x.maxNights, n)), guests = Math.max(x.minGuests, Math.min(x.maxGuests, g));
  if (trip === 'harbour') why.push(nights === 1 ? 'One night is enough for a full day at sea if you land by mid-afternoon. Valletta is twenty minutes from the airport.' : 'Two nights in Valletta gives you two full days at sea without long transfers.');
  if (trip === 'gozo') why.push(`Gozo has the best diving on the islands, and for ${guests} of you a private farmhouse beats hotel suites.`);
  if (trip === 'villa') why.push(`With ${guests} of you and ${nights} nights, a whole villa and a crewed yacht means nobody else is around at any point.`);
  if (n !== nights) why.push(`${x.name} is ${x.nightsLabel}, so I have set it to ${nights}.`);
  if (g !== guests) why.push(`${x.name} is for ${x.minGuests} to ${x.maxGuests} guests, so I have planned it for ${guests}. You can change this on the next step.`);
  if (a.occasion === 'o-offsite') why.push('For an offsite: a quiet room ashore each morning, then the boat from one o’clock, so the work gets done first.');

  const addons = [];
  const base = VESSELS.find((v) => (v.included || []).includes(trip));
  const want = a.feel === 'all' ? 'v-super' : a.feel === 'space' ? 'v-yacht' : null;
  if (want && want !== base.id) { addons.push(want); why.push(want === 'v-super' ? 'The 45m superyacht has seven crew, a tender and jet skis, so the group can split up and meet again for lunch.' : 'The 30m yacht has shade, cabins and a chef, which suits a group better than a fast boat.'); }
  if (!want && trip !== 'villa') why.push('The fast day boat gets you to the dive sites quickest, and it is included.');
  if (a.occasion) addons.push(a.occasion);
  for (const id of a.needs || []) { const e = EXTRAS.find((z) => z.id === id); if (e && !(e.not || []).includes(trip)) addons.push(id); }

  // A sample date in the window they gave, preferring a Monday to Wednesday arrival.
  const today = todayISO();
  const from = a.month ? nextMonthStart(today, a.month) : addDays(today, { soon: Math.max(CONFIG.leadDaysEscape, 7), mid: 35, late: 120, any: 63 }[a.when || 'any']);
  return { trip, nights, guests, focus: a.focus || 'mixed', addons, why, from };
}
function nextMonthStart(today, m) {
  let y = +today.slice(0, 4); if (m < +today.slice(5, 7)) y++;
  const d = `${y}-${String(m).padStart(2, '0')}-01`;
  return d < addDays(today, CONFIG.leadDaysEscape) ? addDays(today, CONFIG.leadDaysEscape) : d;
}

/**
 * Mount the consultant into `root`.
 * hooks.firstFree(plan, fromDate) -> ISO date or null (uses live availability)
 * hooks.apply(plan, date) -> hand the plan to the booking form
 */
export function mountConsultant(root, hooks) {
  let a = {}, i = 0, asked = [];
  const saved = load();
  const log = root.querySelector('.cs-log'), act = root.querySelector('.cs-act');
  const say = (html, who = 'bot', top = false) => {
    log.insertAdjacentHTML('beforeend', `<div class="cs-msg ${who}">${html}</div>`);
    const el = log.lastElementChild, inner = log.scrollHeight > log.clientHeight + 4;
    if (inner) log.scrollTop = top ? el.offsetTop - log.offsetTop - 12 : log.scrollHeight;
    else if (started) el.scrollIntoView({ block: top ? 'start' : 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    return el;
  };
  let started = false;
  const nextQ = () => { while (i < Q.length && a[Q[i].id] !== undefined) i++; return Q[i]; };

  function intro() {
    log.innerHTML = ''; a = {}; i = 0; asked = [];
    say('I’m the trip consultant. Tell me who is coming and what the trip is for, and I will put together the trip that fits, with the full price. It takes about a minute.');
    act.innerHTML = `<form class="cs-free"><label for="csText" class="vh">Describe the trip</label><textarea id="csText" rows="2" placeholder="For example: eight of us for my 50th, two nights in June, mostly spearfishing, flying in privately"></textarea>
      <div class="cs-row"><button class="btn btn-gold">Plan it</button><button type="button" class="btn btn-line" data-cs="quick">Answer a few questions instead</button></div></form>`;
  }

  function ask() {
    const q = nextQ();
    if (!q) return finish();
    say(esc(q.ask));
    const sel = new Set();
    act.innerHTML = `<div class="cs-opts" role="group" aria-label="${esc(q.ask)}">${q.opts.map((o, k) => `<button type="button" class="cs-opt" data-k="${k}" ${q.multi ? 'aria-pressed="false"' : ''}>${esc(o.t)}</button>`).join('')}</div>
      <div class="cs-row">${q.multi ? '<button type="button" class="btn btn-dark" data-cs="done">Continue</button><button type="button" class="btn btn-line" data-cs="none">Nothing for now</button>' : ''}${asked.length ? '<button type="button" class="linkbtn" data-cs="back">Back</button>' : ''}</div>`;
    act.querySelector('.cs-opt')?.focus({ preventScroll: true });
    act.onclick = (e) => {
      const b = e.target.closest('[data-k]'), c = e.target.closest('[data-cs]');
      if (b) {
        const o = q.opts[+b.dataset.k];
        if (q.multi) { sel.has(o.v) ? sel.delete(o.v) : sel.add(o.v); b.setAttribute('aria-pressed', sel.has(o.v)); return; }
        a[q.id] = o.v; asked.push(q.id); say(esc(o.t), 'me'); i++; save(); setTimeout(ask, 180);
      }
      if (c?.dataset.cs === 'done' || c?.dataset.cs === 'none') {
        a[q.id] = c.dataset.cs === 'none' ? [] : [...sel]; asked.push(q.id);
        say(esc(a[q.id].length ? q.opts.filter((o) => sel.has(o.v)).map((o) => o.t).join(', ') : 'Nothing for now'), 'me'); i++; save(); setTimeout(ask, 180);
      }
      if (c?.dataset.cs === 'back') { const id = asked.pop(); delete a[id]; i = Q.findIndex((z) => z.id === id); for (let k = 0; k < 3; k++) log.lastElementChild?.remove(); ask(); }
    };
  }

  function save() { keep({ a }); }

  function finish() {
    const p = recommend(a), x = EXPERIENCES[p.trip];
    const date = hooks.firstFree(p, p.from) || p.from;
    const st = { experience: p.trip, focus: p.focus, date, nights: p.nights, guests: p.guests, addons: p.addons };
    const q = quote(st, {});
    const lines = q.lines.filter((l) => l.amount !== 0 || l.addon);
    say(`<div class="cs-rec">
      <span class="cs-tag">My recommendation</span>
      <h3>${esc(x.name)}</h3>
      <p class="cs-meta">${p.guests} guests, ${p.nights} night${p.nights > 1 ? 's' : ''}, ${esc(x.stay.charAt(0).toLowerCase() + x.stay.slice(1))}</p>
      <ul class="cs-why">${p.why.map((w) => `<li>${esc(w)}</li>`).join('')}</ul>
      <ul class="cs-lines">${lines.map((l) => `<li class="${l.offer ? 'off' : ''}"><span>${esc(l.amount === 0 ? l.label.split(':')[0] + ' (included)' : l.label)}</span><span>${l.amount === 0 ? '' : (l.amount < 0 ? '−' : '') + fmtEUR(Math.abs(l.amount))}</span></li>`).join('')}</ul>
      <div class="cs-total"><span>Total, everything included</span><b>${fmtEUR(q.total)}</b></div>
      <p class="cs-note">${fmtEUR(q.perGuest)} a guest, priced for arrival on ${new Date(date + 'T00:00:00Z').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })}${q.saving ? `, which saves ${fmtEUR(q.saving)} with the offers above` : ''}. You can pick another day on the next step and see its price.</p>
    </div>`, 'bot', true);
    act.innerHTML = `<div class="cs-row"><button type="button" class="btn btn-gold" data-cs="book">Check dates and book this</button><button type="button" class="btn btn-line" data-cs="edit">Change an answer</button><button type="button" class="linkbtn" data-cs="restart">Start again</button></div>`;
    act.onclick = (e) => {
      const c = e.target.closest('[data-cs]'); if (!c) return;
      if (c.dataset.cs === 'book') hooks.apply(st, p);
      if (c.dataset.cs === 'restart') { keep(null); intro(); bindFree(); }
      if (c.dataset.cs === 'edit') {
        say('Which answer would you like to change?');
        act.innerHTML = `<div class="cs-opts">${Q.filter((qq) => a[qq.id] !== undefined).map((qq) => `<button type="button" class="cs-opt" data-q="${qq.id}">${esc(qq.ask.replace(/\?.*$/, '?'))}</button>`).join('')}</div>`;
        act.onclick = (ev) => { const b = ev.target.closest('[data-q]'); if (!b) return; delete a[b.dataset.q]; i = 0; asked = []; ask(); };
      }
    };
    save();
  }

  function bindFree() {
    const f = act.querySelector('.cs-free'); if (!f) return;
    f.onsubmit = (e) => {
      e.preventDefault(); const v = f.querySelector('textarea').value.trim();
      if (!v) { f.querySelector('textarea').focus(); return; }
      started = true; say(esc(v), 'me'); a = parse(v); i = 0; asked = [];
      const got = Object.keys(a).length;
      if (a.month && !a.when) a.when = 'any';
      setTimeout(() => { say(got ? 'Thank you. I have what I need from that, and only a couple of questions left.' : 'Thank you. A few quick questions so I get it right.'); setTimeout(ask, 220); }, 180);
    };
    act.onclick = (e) => { if (e.target.closest('[data-cs=quick]')) { started = true; a = {}; i = 0; asked = []; ask(); } };
  }

  intro(); bindFree();
  if (saved?.a && Object.keys(saved.a).length) {
    a = saved.a; i = 0; asked = [];
    log.innerHTML = ''; say('Welcome back. Here is where we got to.');
    nextQ() ? ask() : finish();
  }
  root.querySelector('[data-cs=reset]')?.addEventListener('click', () => { keep(null); intro(); bindFree(); });
  return { focus: () => (root.querySelector('textarea') || root.querySelector('.cs-opt'))?.focus({ preventScroll: true }) };
}
