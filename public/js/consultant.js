// Planning with Brían: the first thing a visitor uses.
// Brían's own questions, in his voice. Each answer gets something useful back,
// and the end is one trip, written as a short plan, with one all-in price.
// It runs on rules written from his experience, so it answers instantly,
// always quotes the real price and never pretends a person is typing.
import { CONFIG, EXPERIENCES, VESSELS, EXTRAS, OCCASIONS, quote, addDays, todayISO, fmtEUR } from './catalog.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const KEY = 'ch_plan_v2';
const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || null; } catch { return null; } };
const keep = (v) => { try { localStorage.setItem(KEY, JSON.stringify(v)); } catch {} };

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const MONTH_NAME = MONTHS.map((m) => m[0].toUpperCase() + m.slice(1));
const WORDNUM = { two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, couple: 2, pair: 2 };
const NUMWORD = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];

// What Brían would say back to each answer. Short, specific, useful.
const REPLY = {
  guests: {
    2: 'Just the two of you. Then the boat goes wherever the water is best that morning, not wherever suits a group.',
    4: 'A good size. Everyone fits at one table, and nobody is left waiting on the boat while the others dive.',
    6: 'Six to eight is the number I like best: enough for a proper long lunch, few enough that it still feels like your boat.',
    10: 'A big table. I split the mornings so the divers and the swimmers each get the water they want, and bring everyone together for lunch.',
  },
  occasion: {
    'o-friends': 'Then it is mostly about time together. I keep the evenings loose and make the last lunch a long one.',
    'o-offsite': 'Then mornings are for the work and afternoons for the sea, in that order. People think better after a dive, but not before the meeting.',
    'o-deal': 'Congratulations. The last night should mark it properly. I will keep that evening for dinner on the water.',
    'o-birthday': 'Then there should be one moment everyone remembers. Leave that part to me.',
    '': 'No reason needed. Those are often the best trips.',
  },
  nights: {
    1: 'One night works if you land before three. You will be in the water by four, and back at the aircraft by six the next evening.',
    2: 'Two nights gives you one completely unhurried day. That is the day people remember.',
    3: 'Three nights lets the middle day go wherever the weather says, and nobody watches the clock.',
    4: 'Four nights is enough for Gozo, Comino and a day offshore for the big fish.',
  },
  focus: {
    spear: 'Good. The best breath-hold water is off Gozo’s west coast, and the fish there are still wary, which is how it should be.',
    scuba: 'Then the wrecks. The Um El Faroud sits upright in 36 metres; on a calm morning it is one of the great dives of the Mediterranean.',
    biggame: 'Then a day offshore on a proper sportfisher, leaving at first light. Catch and release, unless you want it for dinner.',
    mixed: 'That is most groups. The skipper reads the sea each morning and plans around it, so nobody spends the day watching the others.',
  },
  feel: {
    fast: 'Then the fast boat. The best sites are twenty minutes away instead of an hour, and the day starts when you want it to.',
    space: 'Then a yacht with shade, cabins and a chef on board. People stay out longer when lunch is cooked where they are.',
    all: 'Understood. I will put you on the 45 metre, with the tender and the toys, and choose everything else to match.',
  },
  needs: {
    fbo: 'There will be a car at the foot of the aircraft steps.',
    security: 'Your officer will be with you on board and ashore, and gets the plan a week before.',
    photo: 'The filmmaker swims with you, so you are in the film rather than behind the camera.',
    chef: 'I will keep one evening for a guest chef cooking what you caught.',
  },
};
const MONTH_NOTE = (m) => m === 12 || m <= 3 ? 'Winter water is about 15 to 17 degrees, so thicker suits, but the visibility is at its best and the sites are yours alone. If the gregale blows from the north-east, we simply go to the sheltered side.'
  : m <= 5 ? 'The water is warming, around 17 to 20 degrees, the islands are still green and the summer boats have not arrived.'
  : m <= 7 ? 'The water is 22 to 25 degrees and very clear. We go out early and are back in the shade for lunch.'
  : m <= 9 ? 'The warmest water of the year, around 26 degrees, and from the middle of August the dorado are running.'
  : 'My favourite time. The sea still holds the summer’s warmth, around 22 degrees, and the islands are quiet again.';

// Brían's questions, in his words.
const Q = [
  { id: 'guests', ask: 'Who is coming? Just give me a number, including you.', opts: [
    { v: 2, t: 'The two of us' }, { v: 4, t: 'Three to five' }, { v: 6, t: 'Six to eight' }, { v: 10, t: 'Nine to twelve' }] },
  { id: 'occasion', ask: 'And what is the trip for?', opts: [
    { v: 'o-friends', t: 'Time with friends' }, { v: 'o-offsite', t: 'Time away with my team' }, { v: 'o-deal', t: 'Marking a deal' }, { v: 'o-birthday', t: 'A birthday or milestone' }, { v: '', t: 'No particular reason' }] },
  { id: 'nights', ask: 'How long can you give it?', opts: [
    { v: 1, t: 'One night' }, { v: 2, t: 'Two nights' }, { v: 3, t: 'Three nights' }, { v: 4, t: 'Four nights' }] },
  { id: 'focus', ask: 'What would make the time at sea for you?', opts: [
    { v: 'spear', t: 'Freediving and spearfishing' }, { v: 'scuba', t: 'Scuba and the wrecks' }, { v: 'biggame', t: 'Big fish, offshore' }, { v: 'mixed', t: 'A bit of everything, or not everyone dives' }] },
  { id: 'feel', ask: 'On the water, how should it feel?', opts: [
    { v: 'fast', t: 'Quick and simple, straight to the best sites' }, { v: 'space', t: 'Room to spread out, lunch cooked on board' }, { v: 'all', t: 'Nothing held back' }] },
  { id: 'needs', ask: 'Is there anything I should take care of before you arrive? Choose any that apply.', multi: true, opts: [
    { v: 'fbo', t: 'We are flying in privately' }, { v: 'security', t: 'Someone travels with security' }, { v: 'photo', t: 'I would like it filmed' }, { v: 'chef', t: 'One truly special dinner' }] },
  { id: 'when', ask: 'And roughly when?', opts: [
    { v: 'soon', t: 'In the next few weeks' }, { v: 'mid', t: 'In one to three months' }, { v: 'late', t: 'Later in the year' }, { v: 'any', t: 'Whenever is best' }] },
];

const bucket = (g) => (g <= 2 ? 2 : g <= 5 ? 4 : g <= 8 ? 6 : 10);
const monthOf = (a) => a.month || (() => { const m = +todayISO().slice(5, 7); const add = { soon: 0, mid: 2, late: 5 }[a.when]; return add === undefined ? null : ((m - 1 + add) % 12) + 1; })();

// Reflect back what was understood from a free-text description, in plain words.
function echo(a) {
  const bits = [];
  if (a.guests) bits.push(a.guests === 2 ? 'the two of you' : `${NUMWORD[a.guests] || a.guests} of you`);
  const occ = { 'o-birthday': 'for a birthday', 'o-offsite': 'with your team', 'o-deal': 'to mark a deal', 'o-friends': 'with friends' }[a.occasion];
  if (occ) bits.push(occ);
  if (a.nights) bits.push(`${NUMWORD[a.nights]} night${a.nights > 1 ? 's' : ''}`);
  if (a.month) bits.push(`in ${MONTH_NAME[a.month - 1]}`);
  const foc = { spear: 'mostly in the water with a speargun', scuba: 'mostly diving', biggame: 'after the big fish', mixed: 'a bit of everything at sea' }[a.focus];
  if (foc) bits.push(foc);
  if ((a.needs || []).includes('fbo')) bits.push('flying in privately');
  if (!bits.length) return '';
  const s = bits.length > 1 ? `${bits.slice(0, -1).join(', ')} and ${bits.at(-1)}` : bits[0];
  return s.charAt(0).toUpperCase() + s.slice(1) + '.';
}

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

// Turn the answers into one trip, written as a short day-by-day plan.
export function recommend(a) {
  const g = Math.max(2, Math.min(12, a.guests || 4)), n = a.nights || 2;
  let trip;
  if (n >= 3 && g >= 6) trip = 'villa';
  else if (n >= 2 && g >= 4) trip = 'gozo';
  else if (g <= 8 && n <= 2) trip = 'harbour';
  else trip = g >= 6 ? 'villa' : 'gozo';
  const x = EXPERIENCES[trip];
  const nights = Math.max(x.minNights, Math.min(x.maxNights, n)), guests = Math.max(x.minGuests, Math.min(x.maxGuests, g));
  const notes = [];
  if (n !== nights) notes.push(`I have made it ${NUMWORD[nights]} night${nights > 1 ? 's' : ''}, because that is what this trip needs to work properly.`);
  if (g !== guests) notes.push(`It is planned for ${guests}; you can change the number on the next step.`);

  const addons = [];
  const base = VESSELS.find((v) => (v.included || []).includes(trip));
  const want = a.feel === 'all' ? 'v-super' : a.feel === 'space' ? 'v-yacht' : null;
  if (want && want !== base.id) addons.push(want);
  const boat = VESSELS.find((v) => v.id === (addons[0] || base.id));
  if (a.occasion) addons.push(a.occasion);
  const needs = (a.needs || []).filter((id) => { const e = EXTRAS.find((z) => z.id === id); return e && !(e.not || []).includes(trip); });
  addons.push(...needs);

  const boatName = boat.id === 'v-day' ? 'the boat' : boat.id === 'v-yacht' ? 'the yacht' : 'the 45 metre';
  const arrive = {
    harbour: `${needs.includes('fbo') ? 'A car meets you at the aircraft' : 'A car meets you at arrivals'}, and you are in Valletta in twenty minutes. By four you are on ${boatName}, swimming off Comino as the light goes.`,
    gozo: `${needs.includes('fbo') ? 'A car meets you at the aircraft' : 'A car meets you at arrivals'}, and the helicopter or the fast boat has you on Gozo within half an hour. The farmhouse is yours; dinner is on the terrace, with the pool lit.`,
    villa: `${needs.includes('fbo') ? 'Cars meet you at the aircraft' : 'Cars meet you at arrivals'}. At the villa the staff have unpacked for you before the first drink is poured.`,
  }[trip];
  const sea = {
    spear: trip === 'harbour'
      ? `Out early to the reefs off Comino with a freediving instructor beside you. Lunch on ${boatName}, made from what you shot.`
      : `Out early to the reefs off Dwejra with a freediving instructor beside you. Lunch on ${boatName}, made from what you shot.`,
    scuba: trip === 'gozo'
      ? 'The Blue Hole and the Inland Sea at Dwejra in the morning, while the water is still. A second, easier dive at Xlendi after lunch.'
      : 'The Um El Faroud in the morning, while the water is still. A second, easier dive on HMS Maori, just off Valletta, after lunch.',
    biggame: `Off at first light on the sportfisher for amberjack and dorado. ${guests > 2 ? `The others follow on ${boatName} and you meet at a cove for lunch.` : 'Back by mid-afternoon for the spa.'}`,
    mixed: 'The skipper chooses by the wind. A dive for the divers, the Blue Lagoon before the day boats arrive for everyone else, and lunch together.',
  }[a.focus || 'mixed'];
  const slow = 'A slower morning: a treatment each in the spa. In the afternoon, the caves on the south side of Comino.';
  const third = 'A day offshore, or a second day at your favourite site from the trip so far. Your choice on the morning.';
  const morning = a.occasion === 'o-offsite' ? 'The morning is for work, in a quiet room ashore with everything you need; the boat leaves at one. ' : '';
  const evening = {
    'o-deal': 'In the evening, a private dinner on the water, with a bottle from the year you founded the company.',
    'o-birthday': 'The boat is dressed for the birthday, and in the evening there is cake and a bottle from the year you were born.',
  }[a.occasion] || '';
  const chef = needs.includes('chef') ? 'A guest chef cooks your catch on deck that night.' : '';
  const extras = [needs.includes('photo') && 'A filmmaker swims with you all day; the edit is ready before you fly.', needs.includes('security') && 'Your security officer has the plan a week ahead and is with you throughout.'].filter(Boolean).join(' ');
  const lunch = a.occasion === 'o-friends' ? 'a long lunch at a fish restaurant in Marsaxlokk, closed to everyone but you' : 'a long lunch';
  const car = needs.includes('fbo') ? 'the aircraft' : 'the airport';
  const j = (...t) => t.filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();

  const days = [];
  if (nights === 1) {
    days.push(['The afternoon you land', j(arrive, evening || 'Dinner on a terrace above the Grand Harbour.', chef)]);
    days.push(['The next day', j(morning, sea, extras, a.occasion === 'o-friends' ? `Then ${lunch}, and the car to ${car} by six.` : `The car has you at ${car} by six.`)]);
  } else {
    days.push(['Day one', j(arrive, trip === 'harbour' ? 'Dinner on a terrace above the Grand Harbour.' : '')]);
    days.push(['Day two', j(morning, sea, extras)]);
    if (nights >= 3) days.push(['Day three', morning ? 'After a shorter morning’s work, a treatment each in the spa, then the caves on the south side of Comino.' : slow]);
    if (nights >= 4) days.push(['Day four', third]);
    days[days.length - 1][1] = j(days[days.length - 1][1], evening, chef);
    days.push([`Day ${NUMWORD[nights + 1]}`, `A last swim, ${lunch}, and the car to ${car}.`]);
  }

  const today = todayISO();
  const from = a.month ? nextMonthStart(today, a.month) : addDays(today, { soon: Math.max(CONFIG.leadDaysEscape, 7), mid: 35, late: 150, any: 63 }[a.when || 'any']);
  return { trip, nights, guests, focus: a.focus || 'mixed', addons, days, notes, from, boat };
}
function nextMonthStart(today, m) {
  let y = +today.slice(0, 4); if (m < +today.slice(5, 7)) y++;
  const d = `${y}-${String(m).padStart(2, '0')}-01`;
  return d < addDays(today, CONFIG.leadDaysEscape) ? addDays(today, CONFIG.leadDaysEscape) : d;
}

/**
 * Mount the conversation into `root`.
 * hooks.firstFree(plan, fromDate) -> ISO date or null (uses live availability)
 * hooks.apply(state) -> hand the plan to the booking form
 */
export function mountConsultant(root, hooks) {
  let a = {}, i = 0, asked = [], started = false;
  const log = root.querySelector('.cs-log'), act = root.querySelector('.cs-act');
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const say = (html, who = 'bot', top = false) => {
    log.insertAdjacentHTML('beforeend', `<div class="cs-msg ${who}">${html}</div>`);
    const el = log.lastElementChild, inner = log.scrollHeight > log.clientHeight + 4;
    if (inner) log.scrollTop = top ? el.offsetTop - log.offsetTop - 12 : log.scrollHeight;
    else if (started) el.scrollIntoView({ block: top ? 'start' : 'nearest', behavior: calm ? 'auto' : 'smooth' });
    return el;
  };
  // A short, natural pause before Brían's next line; none if the visitor prefers less motion.
  const then = (fn, ms = 420) => { act.classList.add('wait'); setTimeout(() => { act.classList.remove('wait'); fn(); }, calm ? 0 : ms); };
  const nextQ = () => { while (i < Q.length && a[Q[i].id] !== undefined) i++; return Q[i]; };
  const save = () => keep({ a });

  function intro() {
    log.innerHTML = ''; a = {}; i = 0; asked = [];
    say('Hello. Before you look at prices, tell me a little about the trip: who is coming, what it is for, and roughly when. A sentence is plenty. I will come back with what I would do.');
    act.innerHTML = `<form class="cs-free"><label for="csText" class="vh">Tell Brían about the trip</label><textarea id="csText" rows="2" placeholder="For example: eight of us for my fiftieth, two nights in June, mostly spearfishing, flying in privately"></textarea>
      <div class="cs-row"><button class="btn btn-gold">Continue</button><button type="button" class="linkbtn" data-cs="quick">I would rather answer a few questions</button></div></form>`;
    bindFree();
  }

  function replyTo(q, v) {
    if (q.id === 'guests') return REPLY.guests[bucket(v)];
    if (q.id === 'needs') return v.length ? v.map((id) => REPLY.needs[id]).join(' ') : 'Then I will keep it simple.';
    if (q.id === 'when') { const m = monthOf({ ...a, when: v }); return v === 'any' ? 'Then come in late September or October if you can. The sea is still warm and the islands are quiet again.' : m ? MONTH_NOTE(m) : ''; }
    return (REPLY[q.id] || {})[v] || '';
  }

  function ask() {
    const q = nextQ();
    if (!q) return finish();
    say(esc(q.ask));
    const sel = new Set();
    act.innerHTML = `<div class="cs-opts" role="group" aria-label="${esc(q.ask)}">${q.opts.map((o, k) => `<button type="button" class="cs-opt" data-k="${k}" ${q.multi ? 'aria-pressed="false"' : ''}>${esc(o.t)}</button>`).join('')}</div>
      <div class="cs-row">${q.multi ? '<button type="button" class="btn btn-dark" data-cs="done">Continue</button><button type="button" class="linkbtn" data-cs="none">Nothing, thank you</button>' : ''}${asked.length ? '<button type="button" class="linkbtn" data-cs="back">Back</button>' : ''}</div>`;
    if (started) act.querySelector('.cs-opt')?.focus({ preventScroll: true });
    const answer = (v, label) => {
      a[q.id] = v; asked.push(q.id); say(esc(label), 'me'); i++; save();
      const r = replyTo(q, v);
      then(() => { if (r) say(esc(r)); then(ask, r ? 650 : 200); });
    };
    act.onclick = (e) => {
      if (act.classList.contains('wait')) return;
      const b = e.target.closest('[data-k]'), c = e.target.closest('[data-cs]');
      if (b) {
        const o = q.opts[+b.dataset.k];
        if (q.multi) { sel.has(o.v) ? sel.delete(o.v) : sel.add(o.v); b.setAttribute('aria-pressed', sel.has(o.v)); return; }
        answer(o.v, o.t);
      }
      if (c?.dataset.cs === 'done' || c?.dataset.cs === 'none') {
        const v = c.dataset.cs === 'none' ? [] : [...sel];
        answer(v, v.length ? q.opts.filter((o) => sel.has(o.v)).map((o) => o.t).join(', ') : 'Nothing, thank you');
      }
      if (c?.dataset.cs === 'back') {
        const id = asked.pop(); delete a[id]; i = Q.findIndex((z) => z.id === id);
        // remove: this question, Brían's reply (if any), the answer, and the previous question
        const msgs = [...log.children]; let k = msgs.length - 1, removed = 0;
        while (k >= 0 && removed < 1) { if (msgs[k].classList.contains('me')) removed++; msgs[k].remove(); k--; }
        if (k >= 0 && msgs[k].classList.contains('bot')) msgs[k].remove();
        ask();
      }
    };
  }

  function finish() {
    const p = recommend(a), x = EXPERIENCES[p.trip];
    const date = hooks.firstFree(p, p.from) || p.from;
    const st = { experience: p.trip, focus: p.focus, date, nights: p.nights, guests: p.guests, addons: p.addons };
    const q = quote(st, {});
    const when = new Date(date + 'T00:00:00Z').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
    const covered = q.lines.map((l) => `<li><span>${esc(l.amount === 0 ? l.label.split(':')[0] : l.label)}</span><span>${l.amount === 0 ? 'with my compliments' : fmtEUR(l.amount)}</span></li>`).join('');
    say(`<div class="cs-rec">
      <p class="cs-lead">Here is what I would do.</p>
      <h3>${esc(x.name)}</h3>
      <p class="cs-meta">${p.guests === 2 ? 'The two of you' : NUMWORD[p.guests][0].toUpperCase() + NUMWORD[p.guests].slice(1) + ' of you'}, ${NUMWORD[p.nights]} night${p.nights > 1 ? 's' : ''}. ${esc(x.stay)}, and a ${esc(p.boat.name.toLowerCase())}${p.boat.id === 'v-day' ? ' with a skipper and guide' : ' with its crew'}.</p>
      <ol class="cs-days">${p.days.map(([h, t]) => `<li><b>${esc(h)}</b><span>${esc(t)}</span></li>`).join('')}</ol>
      ${p.notes.length ? `<p class="cs-aside">${esc(p.notes.join(' '))}</p>` : ''}
      <div class="cs-total"><span>For all of you, everything included</span><b>${fmtEUR(q.total)}</b></div>
      <details class="cs-cover"><summary>What the price covers</summary><ul>${covered}</ul><p>${esc(x.includes.join('. '))}. Every meal, drink and transfer.</p></details>
      <p class="cs-note">I have pencilled in ${esc(when)}. The next step shows every other date, and a 30% deposit holds the one you choose.</p>
    </div>`, 'bot', true);
    act.innerHTML = `<div class="cs-row"><button type="button" class="btn btn-gold" data-cs="book">Reserve this trip</button><button type="button" class="btn btn-line" data-cs="edit">Change something</button><button type="button" class="linkbtn" data-cs="restart">Start again</button></div>`;
    act.onclick = (e) => {
      const c = e.target.closest('[data-cs]'); if (!c) return;
      if (c.dataset.cs === 'book') hooks.apply(st);
      if (c.dataset.cs === 'restart') { keep(null); intro(); }
      if (c.dataset.cs === 'edit') {
        say('Of course. What would you like to change?');
        act.innerHTML = `<div class="cs-opts">${Q.filter((qq) => a[qq.id] !== undefined).map((qq) => `<button type="button" class="cs-opt" data-q="${qq.id}">${esc({ guests: 'Who is coming', occasion: 'What it is for', nights: 'How long', focus: 'What we do at sea', feel: 'The boat', needs: 'What I take care of', when: 'When' }[qq.id])}</button>`).join('')}</div>`;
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
      if (a.month && !a.when) a.when = 'any';
      act.innerHTML = '';
      const heard = echo(a), left = Q.filter((qq) => a[qq.id] === undefined).length;
      const insight = a.month ? MONTH_NOTE(a.month) : a.nights ? REPLY.nights[a.nights] : a.guests ? REPLY.guests[bucket(a.guests)] : '';
      then(() => {
        say(esc(heard ? `${heard} ${insight}` : 'Thank you. Let me ask a few things so I get it right.'));
        then(() => { if (heard && left) say(esc(left === 1 ? 'One more thing.' : `A ${left <= 3 ? 'couple' : 'few'} more things, and I will have it.`)); then(ask, 300); }, heard ? 900 : 300);
      });
    };
    act.onclick = (e) => { if (e.target.closest('[data-cs=quick]')) { started = true; a = {}; i = 0; asked = []; act.innerHTML = ''; then(ask, 150); } };
  }

  const saved = load();
  if (saved?.a && Object.keys(saved.a).length) {
    a = saved.a; i = 0; log.innerHTML = '';
    say('Welcome back. Here is where we got to.');
    nextQ() ? ask() : finish();
  } else intro();
  root.querySelector('[data-cs=reset]')?.addEventListener('click', () => { keep(null); started = true; intro(); });
  return { focus: () => (root.querySelector('textarea') || root.querySelector('.cs-opt'))?.focus({ preventScroll: true }) };
}
