/* Gasworks House — weekend planner: a guided sales consultant that learns what the group needs,
   checks live availability, prices the stay per person and hands over to booking, email or WhatsApp. */
(function () {
	'use strict';

	var P = window.GWH_PLAN;
	if (!P || !P.cal) return;
	var cfg = P.cal;
	var DAY = 86400000;
	var today = cfg.today;
	var blocked = {};
	var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

	/* ---------- Helpers ---------- */
	function parse(s) { var p = s.split('-'); return Date.UTC(+p[0], +p[1] - 1, +p[2]); }
	function fmt(t) { return new Date(t).toISOString().slice(0, 10); }
	function add(s, n) { return fmt(parse(s) + n * DAY); }
	function dow(s) { return new Date(parse(s)).getUTCDay(); }
	function isDate(s) { return /^\d{4}-\d{2}-\d{2}$/.test(s || '') && fmt(parse(s)) === s; }
	function nights(a, d) { return Math.round((parse(d) - parse(a)) / DAY); }
	function nice(s, o) { return new Date(parse(s)).toLocaleDateString('en-IE', Object.assign({ timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' }, o || {})); }
	function money(n) { n = Math.round(n * 100) / 100; return '€' + n.toLocaleString('en-IE', { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 }); }
	function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
	function el(tag, cls, html) { var e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; }

	function setBlocked(ranges) {
		blocked = {};
		(ranges || []).forEach(function (r) { for (var n = r[0]; n < r[1]; n = add(n, 1)) blocked[n] = true; });
	}
	setBlocked(cfg.blocked);
	function free(a, d) {
		if (a < today) return false;
		for (var n = a; n < d; n = add(n, 1)) if (blocked[n]) return false;
		return true;
	}
	function refresh() {
		if (!cfg.availability) return;
		fetch(cfg.availability, { cache: 'no-store', credentials: 'omit' })
			.then(function (r) { return r.ok ? r.json() : null; })
			.then(function (d) { if (d && d.blocked) { setBlocked(d.blocked); if (d.today) today = d.today; } })
			.catch(function () {});
	}

	/* ---------- Pricing (mirrors gwh_quote() / gwh_payment_split() on the server) ---------- */
	function quote(a, d, g, c) {
		var p = cfg.pricing, extra = Math.max(0, g - p.baseGuests), base = 0, extras = 0, priced = true, n = 0;
		for (var x = a; x < d; x = add(x, 1)) {
			var w = dow(x), we = w === 5 || w === 6, rate = we ? p.weekend : p.weekday;
			if (rate <= 0) priced = false;
			base += rate;
			extras += extra * (we ? p.weekendExtra : p.weekdayExtra);
			n++;
		}
		var cruise = cfg.cruise ? Math.min(c || 0, g) * cfg.cruise.price : 0;
		return { nights: n, priced: priced && n > 0, base: base, extras: extras, extra: extra, cleaning: p.cleaning, cruise: cruise, total: base + extras + p.cleaning + cruise };
	}
	function split(total, a) {
		var pct = Math.min(100, Math.max(0, cfg.depositPct || 0)), on = add(a, -(cfg.balanceDays || 0));
		if (!cfg.payments || pct <= 0 || pct >= 100 || on <= today) return { now: total, balance: 0, on: '' };
		var now = Math.round(total * pct) / 100;
		return { now: now, balance: Math.round((total - now) * 100) / 100, on: on };
	}
	var stayLength = Math.max(2, cfg.minNights || 1);

	// Free stays starting on a given weekday (5 = Friday, 1 = Monday), soonest first.
	function windows(startDow, len, limit) {
		var out = [], a = today;
		while (dow(a) !== startDow) a = add(a, 1);
		for (var i = 0; i < 60 && out.length < limit; i++, a = add(a, 7)) {
			if (free(a, add(a, len))) out.push([a, add(a, len)]);
		}
		return out;
	}
	// Closest free stays of the same length around dates that are taken.
	function alternatives(a, len) {
		var offsets = [7, -7, 14, -14, 1, -1, 21, -21, 2, -2, 28, -28, 3, -3, 35, 42], out = [];
		offsets.forEach(function (o) {
			var s = add(a, o);
			if (out.length < 4 && s >= today && free(s, add(s, len))) out.push([s, add(s, len)]);
		});
		return out.sort(function (x, y) { return x[0] < y[0] ? -1 : 1; });
	}

	/* ---------- Panel ---------- */
	var panel, log, askForm, launcher, teaser, lastFocus;
	var queue = Promise.resolve(), gen = 0;
	var state = {};
	var resume = null;

	function build() {
		panel = el('div', 'plan');
		panel.setAttribute('role', 'dialog');
		panel.setAttribute('aria-modal', 'false');
		panel.setAttribute('aria-labelledby', 'plan-title');
		panel.hidden = true;
		panel.innerHTML =
			'<div class="plan-head"><span class="plan-avatar" aria-hidden="true">✦</span>' +
				'<div><p class="plan-title" id="plan-title">Weekend planner</p><p class="plan-sub"><span class="plan-live" aria-hidden="true"></span>Live prices &amp; availability</p></div>' +
				'<button type="button" class="plan-restart" data-plan-restart>Start over</button>' +
				'<button type="button" class="plan-x" data-plan-close aria-label="Close planner">×</button></div>' +
			'<div class="plan-log" aria-live="polite" data-plan-log></div>' +
			'<form class="plan-ask" data-plan-ask><label class="screen-reader-text" for="plan-q">Ask a question</label>' +
				'<input id="plan-q" name="q" autocomplete="off" maxlength="300" placeholder="Ask anything: parking, deposit, house rules…">' +
				'<button type="submit" aria-label="Send question">→</button></form>';
		document.body.appendChild(panel);
		log = panel.querySelector('[data-plan-log]');
		askForm = panel.querySelector('[data-plan-ask]');
		panel.querySelector('[data-plan-close]').addEventListener('click', close);
		panel.querySelector('[data-plan-restart]').addEventListener('click', restart);
		document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !panel.hidden && !document.querySelector('.tour-box:not([hidden]), .pay-backdrop:not([hidden])')) { e.preventDefault(); close(); } });
		askForm.addEventListener('submit', function (e) {
			e.preventDefault();
			var q = askForm.q.value.trim();
			if (!q) return;
			askForm.q.value = '';
			me(q);
			answer(q);
		});
	}

	function scroll() { log.scrollTop = log.scrollHeight; }
	function bot(html) { var m = el('div', 'plan-msg plan-bot', html); log.appendChild(m); scroll(); return m; }
	function me(text) { var m = el('div', 'plan-msg plan-me'); m.textContent = text; log.appendChild(m); scroll(); }
	function then(fn) { var g = gen; queue = queue.then(function () { if (g === gen) fn(); }); return queue; }
	function say(html) {
		var g = gen;
		queue = queue.then(function () {
			if (g !== gen) return;
			return new Promise(function (done) {
				var t = el('div', 'plan-typing', '<span></span><span></span><span></span>');
				t.setAttribute('aria-hidden', 'true');
				log.appendChild(t); scroll();
				setTimeout(function () { t.remove(); if (g === gen) bot(html); done(); }, reduce ? 0 : Math.min(900, 280 + html.length * 3));
			});
		});
		return queue;
	}
	function focusIn(node) {
		var f = node.querySelector('button, input, select, a');
		if (f && panel.contains(document.activeElement)) f.focus({ preventScroll: true });
	}
	// Quick replies. Each option: { label, sub?, run }.
	function chips(options, keep) {
		var w = el('div', 'plan-chips');
		options.forEach(function (o) {
			var b = el('button', 'plan-chip' + (o.primary ? ' is-primary' : ''), esc(o.label) + (o.sub ? '<small>' + esc(o.sub) + '</small>' : ''));
			b.type = 'button';
			b.addEventListener('click', function () {
				if (!keep) w.remove();
				me(o.label);
				o.run();
			});
			w.appendChild(b);
		});
		log.appendChild(w);
		scroll();
		focusIn(w);
		return w;
	}

	/* ---------- Conversation ---------- */
	var OCCASIONS = [
		{ label: 'Hen party', value: 'Hen party' },
		{ label: 'Stag party', value: 'Stag party' },
		{ label: 'Joint hen & stag', value: 'Joint hen & stag' },
		{ label: 'Birthday or other', value: 'Other celebration' }
	];
	var occChips = null;

	function greet() {
		say('Hi! 👋 Planning a group weekend in Carrick? Answer three quick questions and I\'ll show you your <strong>exact price per person</strong>, live from our calendar.');
		say('First up: what are you celebrating?');
		then(askOccasion);
	}
	function askOccasion() {
		resume = askOccasion;
		occChips = chips(OCCASIONS.map(function (o) { return { label: o.label, run: function () { occasion(o.value); } }; }));
	}
	function occasion(v) {
		occChips = null;
		state.party = v;
		var line = v === 'Hen party' ? P.lines.hen : v === 'Stag party' ? P.lines.stag : v === 'Joint hen & stag' ? 'A joint party: love it. There\'s room for both crews, with one long table to bring everyone together.' : 'Lovely. The whole house is yours, with no other guests.';
		if (line) say(esc(line));
		askGuests();
	}

	function askGuests() {
		resume = askGuests;
		var p = cfg.pricing;
		say('How many of you are coming? The whole house takes up to <strong>' + cfg.maxGuests + '</strong>.');
		then(function () {
			var f = el('form', 'plan-step', '<button type="button" class="plan-pm" data-d="-1" aria-label="Fewer guests">−</button>' +
				'<input type="number" name="g" inputmode="numeric" min="1" max="' + cfg.maxGuests + '" value="' + (state.guests || p.baseGuests || 12) + '" aria-label="Number of guests">' +
				'<button type="button" class="plan-pm" data-d="1" aria-label="More guests">+</button>' +
				'<button type="submit" class="plan-go">Next</button>');
			var input = f.g;
			f.addEventListener('click', function (e) {
				var b = e.target.closest('[data-d]');
				if (!b) return;
				input.value = Math.min(cfg.maxGuests, Math.max(1, (parseInt(input.value, 10) || 0) + +b.getAttribute('data-d')));
			});
			f.addEventListener('submit', function (e) {
				e.preventDefault();
				var g = parseInt(input.value, 10);
				if (!(g >= 1 && g <= cfg.maxGuests)) { input.setCustomValidity('Choose between 1 and ' + cfg.maxGuests + '.'); input.reportValidity(); return; }
				input.setCustomValidity('');
				f.remove();
				me(g + (g === 1 ? ' guest' : ' guests'));
				state.guests = g;
				if (g > p.baseGuests && (p.weekendExtra || p.weekdayExtra)) {
					say('Room for everyone. The price covers the first ' + p.baseGuests + ', then it\'s ' + money(p.weekdayExtra) + ' midweek or ' + money(p.weekendExtra) + ' at weekends per extra person, per night.');
				}
				state.arrival ? result() : askWhen();
			});
			log.appendChild(f);
			scroll();
			var go = f.querySelector('.plan-go');
			if (panel.contains(document.activeElement)) go.focus({ preventScroll: true });
		});
	}

	function askWhen() {
		resume = askWhen;
		say('When are you thinking?');
		then(function () {
			chips([
				{ label: 'Show me free weekends', run: function () { showWindows(5, 'weekends'); } },
				{ label: 'I have dates in mind', run: askDates },
				{ label: 'Cheaper midweek dates', run: function () { showWindows(1, 'midweek stays'); } }
			]);
		});
	}

	function windowChip(w) {
		var q = quote(w[0], w[1], state.guests, 0);
		return {
			label: nice(w[0]) + ' – ' + nice(w[1]),
			sub: q.priced ? money(q.total) + ' · ' + money(q.total / state.guests) + ' each' : 'Price on request',
			run: function () { chosen(w[0], w[1]); }
		};
	}

	function showWindows(startDow, name) {
		resume = function () { showWindows(startDow, name); };
		var list = windows(startDow, stayLength, 6);
		if (!list.length) {
			say('We\'re fully booked for ' + name + ' over the next year. Try the other option, or message us and we\'ll check for cancellations.');
			then(askWhen);
			return;
		}
		say('These ' + name + ' are free right now. Prices are for your group of ' + state.guests + ':');
		then(function () {
			var opts = list.map(windowChip);
			opts.push({ label: startDow === 5 ? 'Cheaper midweek dates' : 'Show weekends instead', run: function () { showWindows(startDow === 5 ? 1 : 5, startDow === 5 ? 'midweek stays' : 'weekends'); } });
			opts.push({ label: 'Pick my own dates', run: askDates });
			chips(opts).classList.add('is-list');
		});
	}

	function askDates() {
		resume = askDates;
		say('Pick your arrival date and how many nights you\'d like.');
		then(function () {
			var opts = '';
			for (var n = Math.max(1, cfg.minNights); n <= 7; n++) opts += '<option value="' + n + '"' + (n === stayLength ? ' selected' : '') + '>' + n + ' nights</option>';
			var f = el('form', 'plan-dates', '<label>Arrival<input type="date" name="a" required min="' + today + '" value="' + (state.arrival || '') + '"></label>' +
				'<label>Stay<select name="n">' + opts + '</select></label><button type="submit" class="plan-go">Check</button><p class="plan-err" role="alert" hidden></p>');
			f.addEventListener('submit', function (e) {
				e.preventDefault();
				var a = f.a.value, n = +f.n.value, err = f.querySelector('.plan-err');
				var msg = !isDate(a) ? 'Please choose an arrival date.' : a < today ? 'That date has passed.' : nights(today, a) > 730 ? 'We take bookings up to two years ahead.' : '';
				if (msg) { err.textContent = msg; err.hidden = false; return; }
				f.remove();
				var d = add(a, n);
				me(nice(a) + ' – ' + nice(d, { year: 'numeric' }));
				if (free(a, d)) { chosen(a, d); return; }
				var alt = alternatives(a, n);
				say('Ah, sorry: some of those nights are already booked.' + (alt.length ? ' The closest free dates for ' + n + ' nights are:' : ''));
				then(function () {
					var o = alt.map(windowChip);
					o.push({ label: 'Show me free weekends', run: function () { showWindows(5, 'weekends'); } });
					o.push({ label: 'Try other dates', run: askDates });
					chips(o).classList.add('is-list');
				});
			});
			log.appendChild(f);
			scroll();
			if (panel.contains(document.activeElement)) f.a.focus({ preventScroll: true });
		});
	}

	function chosen(a, d) {
		state.arrival = a;
		state.departure = d;
		if (cfg.cruise && state.cruise == null) {
			resume = function () { chosen(a, d); };
			say('Nice choice. Want to add the <strong>' + esc(cfg.cruise.name) + '</strong>? ' + esc(cfg.cruise.description || '') + ' ' + money(cfg.cruise.price) + ' per person.');
			then(function () {
				chips([
					{ label: 'Yes, all ' + state.guests + ' of us', run: function () { state.cruise = state.guests; result(); } },
					{ label: 'Not this time', run: function () { state.cruise = 0; result(); } }
				]);
			});
			return;
		}
		result();
	}

	function summaryText() {
		return state.party + ' at Gasworks House: ' + nice(state.arrival) + ' – ' + nice(state.departure, { year: 'numeric' }) + ', ' + state.guests + ' guests' + (state.cruise ? ', cruise for ' + state.cruise : '');
	}
	function waLink(text) { return P.whatsapp ? P.whatsapp + '?text=' + encodeURIComponent(text) : ''; }

	function result() {
		resume = null;
		var a = state.arrival, d = state.departure, g = state.guests;
		if (!free(a, d)) {
			say('Those dates have just been taken, sorry. Let\'s find you another weekend.');
			state.arrival = state.departure = null;
			then(askWhen);
			return;
		}
		var q = quote(a, d, g, state.cruise || 0), s = split(q.total, a);
		var soon = nights(today, a) <= 56;
		var html = '<div class="plan-card">' +
			'<p class="plan-card-kicker">Your ' + esc(state.party === 'Other celebration' ? 'group' : state.party.toLowerCase()) + ' weekend</p>' +
			'<p class="plan-card-dates">' + nice(a) + ' → ' + nice(d, { year: 'numeric' }) + '</p>' +
			'<p class="plan-card-meta">' + q.nights + ' nights · ' + g + ' guests · whole house</p>';
		if (q.priced) {
			html += '<p class="plan-pp"><strong>' + money(q.total / g) + '</strong> per person</p><ul class="plan-lines">' +
				'<li><span>House, ' + q.nights + ' nights</span><span>' + money(q.base) + '</span></li>' +
				(q.extras ? '<li><span>' + q.extra + ' extra guests</span><span>' + money(q.extras) + '</span></li>' : '') +
				(q.cleaning ? '<li><span>Cleaning</span><span>' + money(q.cleaning) + '</span></li>' : '') +
				(q.cruise ? '<li><span>' + esc(cfg.cruise.name) + ' × ' + state.cruise + '</span><span>' + money(q.cruise) + '</span></li>' : '') +
				'<li class="is-total"><span>Total</span><span>' + money(q.total) + '</span></li></ul>';
		} else {
			html += '<p class="plan-card-meta">We\'ll confirm the price for these dates.</p>';
		}
		html += '<p class="plan-ok">✓ Free right now' + (soon ? ' · book soon to lock it in' : '') + '</p>';
		if (q.priced && cfg.payments) {
			html += '<p class="plan-dep">' + (s.balance ? 'Secure it today with <strong>' + money(s.now) + '</strong> (' + Math.round(cfg.depositPct) + '%). Balance ' + money(s.balance) + ' on ' + nice(s.on) + '.' : 'Pay <strong>' + money(s.now) + '</strong> today and it\'s yours.') + '</p>';
		} else if (!cfg.payments) {
			html += '<p class="plan-dep">Send a booking request and we\'ll confirm within 24 hours.</p>';
		}
		if (P.features && P.features.length) html += '<ul class="plan-incl">' + P.features.slice(0, 3).map(function (f) { return '<li>' + esc(f) + '</li>'; }).join('') + '</ul>';
		html += '</div>';
		say('Here\'s your weekend, priced live:');
		say(html);
		then(function () {
			var row = el('div', 'plan-actions');
			var book = el('button', 'btn btn-block plan-book', cfg.payments && q.priced ? 'Book these dates · ' + money(s.now) + ' today' : 'Request these dates');
			book.type = 'button';
			book.addEventListener('click', goBook);
			row.appendChild(book);
			var sub = el('div', 'plan-sub-actions');
			var mail = el('button', 'plan-link', 'Email me this quote');
			mail.type = 'button';
			mail.addEventListener('click', function () { mail.disabled = true; emailForm(); });
			sub.appendChild(mail);
			var wa = waLink('Hi! I used your planner: ' + summaryText() + '. ');
			if (wa) sub.appendChild(el('a', 'plan-link', 'Ask us on WhatsApp')).setAttribute('href', wa);
			var change = el('button', 'plan-link', 'Change something');
			change.type = 'button';
			change.addEventListener('click', function () {
				me('Change something');
				chips([
					{ label: 'Different dates', run: function () { state.arrival = null; askWhen(); } },
					{ label: 'Group size', run: askGuests },
					{ label: 'Start over', run: restart }
				]);
			});
			sub.appendChild(change);
			row.appendChild(sub);
			sub.querySelectorAll('a').forEach(function (x) { x.target = '_blank'; x.rel = 'noopener'; });
			log.appendChild(row);
			scroll();
			if (panel.contains(document.activeElement)) book.focus({ preventScroll: true });
		});
	}

	function emailForm() {
		say('Where should I send it? You\'ll get the full breakdown and a link straight back to these dates.');
		then(function () {
			var f = el('form', 'plan-mail', '<label>First name<input name="name" autocomplete="given-name" required maxlength="80" value="' + esc(state.name || '') + '"></label>' +
				'<label>Email<input name="email" type="email" autocomplete="email" required maxlength="120" value="' + esc(state.email || '') + '"></label>' +
				'<input name="website" tabindex="-1" autocomplete="off" class="plan-hp" aria-hidden="true">' +
				'<button type="submit" class="plan-go">Send my quote</button><p class="plan-err" role="alert" hidden></p>');
			f.addEventListener('submit', function (e) {
				e.preventDefault();
				var err = f.querySelector('.plan-err'), btn = f.querySelector('.plan-go');
				var name = f.name.value.trim(), email = f.email.value.trim();
				if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) { err.textContent = 'Please add your name and a valid email address.'; err.hidden = false; return; }
				btn.disabled = true; btn.textContent = 'Sending…'; err.hidden = true;
				fetch(P.quoteUrl, {
					method: 'POST', credentials: 'omit', headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify({ name: name, email: email, website: f.website.value, arrival: state.arrival, departure: state.departure, guests: state.guests, party: state.party, cruise_people: state.cruise || 0 })
				}).then(function (r) { return r.json().then(function (b) { return { ok: r.ok, b: b }; }); })
					.then(function (res) {
						if (!res.ok) throw new Error((res.b && res.b.message) || 'Sorry, that didn\'t send. Please try again.');
						state.name = name; state.email = email;
						f.remove();
						me('Send it to ' + email);
						say(res.b && res.b.note ? esc(res.b.note) : 'Sent ✓ Check your inbox (and spam, just in case). Your dates aren\'t held until you book, so don\'t leave it too long.');
					})
					.catch(function (x) { btn.disabled = false; btn.textContent = 'Send my quote'; err.textContent = x.message || 'Sorry, that didn\'t send. Please try again.'; err.hidden = false; });
			});
			log.appendChild(f);
			scroll();
			if (panel.contains(document.activeElement)) f.name.focus({ preventScroll: true });
		});
	}

	function goBook() {
		var p = { arrival: state.arrival, departure: state.departure, guests: state.guests, party: state.party, cruise: state.cruise || 0, name: state.name, email: state.email };
		var target = document.getElementById('book');
		if (window.GWH_prefill && target) {
			close(true);
			if (window.GWH_go) window.GWH_go('#book');
			window.GWH_prefill(p);
			target.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
			var n = target.querySelector('[name="name"]');
			if (n) setTimeout(function () { n.focus({ preventScroll: true }); }, reduce ? 0 : 600);
			return;
		}
		var q = new URLSearchParams({ plan_a: p.arrival, plan_d: p.departure, plan_g: p.guests, plan_p: p.party });
		if (p.cruise) q.set('plan_c', p.cruise);
		window.location.href = P.bookUrl + (P.bookUrl.indexOf('?') === -1 ? '?' : '&') + q.toString() + '#book';
	}

	/* ---------- Free-text questions ---------- */
	var STOP = 'the a an and or of to in on for is are be we you i it can do does what how when where with our your my there any about at have has this that if'.split(' ');
	var SYN = { dog: 'pets', dogs: 'pets', pet: 'pets', car: 'parking', cars: 'parking', park: 'parking', confetti: 'decorate', balloons: 'decorate', decorations: 'decorate', noise: 'rules', music: 'rules', loud: 'rules', airbnb: 'direct', fees: 'direct', bond: 'deposit', damage: 'deposit', pay: 'book', payment: 'book', nights: 'minimum', activities: 'activities', boat: 'activities', boats: 'activities' };
	function words(s) {
		return (s.toLowerCase().match(/[a-z]+/g) || []).filter(function (w) { return w.length > 2 && STOP.indexOf(w) === -1; }).map(function (w) { return SYN[w] || w.replace(/s$/, ''); });
	}
	function answer(text) {
		var t = text.toLowerCase();
		var hasTrip = state.arrival && state.guests;
		if (/how much|price|cost|quote|per person|expensive|cheap|€|euro/.test(t)) {
			if (hasTrip) { say('Your live price is in the card above. Want to change the dates or group size to compare?'); return; }
			say('I can work that out exactly for your group: it depends on the night of the week and how many of you there are.');
			nudge();
			return;
		}
		if (/availab|free|dates|weekend|vacanc|booked|when/.test(t) && !hasTrip) {
			say('Our calendar is live. Let\'s find you dates:');
			if (!state.guests) { nudge(); return; }
			then(function () { chips([{ label: 'Show me free weekends', run: function () { showWindows(5, 'weekends'); } }, { label: 'I have dates in mind', run: askDates }]); });
			return;
		}
		var w = words(text), best = null, top = 0;
		(P.faqs || []).forEach(function (f) {
			var qw = words(f.q), aw = words(f.a), score = 0;
			w.forEach(function (x) { if (qw.indexOf(x) !== -1) score += 2; else if (aw.indexOf(x) !== -1) score += 1; });
			if (score > top) { top = score; best = f; }
		});
		if (best && top >= 2) {
			say(esc(best.a));
		} else {
			var wa = waLink('Hi! Quick question about Gasworks House: ' + text);
			say('Good question. That one\'s best answered by us directly' +
				(wa ? ': <a href="' + esc(wa) + '" target="_blank" rel="noopener">ask it on WhatsApp</a>' : '') +
				(P.email ? (wa ? ', or email ' : ': email ') + '<a href="mailto:' + esc(P.email) + '">' + esc(P.email) + '</a>' : '') + '.');
		}
		nudge();
	}
	function nudge() {
		if (!resume) return;
		var r = resume;
		then(function () { chips([{ label: 'Carry on planning', primary: true, run: r }]); });
	}

	/* ---------- Open / close ---------- */
	function mobile() { return window.matchMedia('(max-width: 760px)').matches; }
	function open(occ) {
		if (!panel) build();
		hideTeaser(true);
		refresh();
		var first = !log.childNodes.length;
		if (panel.hidden) {
			lastFocus = document.activeElement;
			panel.hidden = false;
			document.documentElement.classList.add('plan-open');
			if (mobile()) document.documentElement.style.overflow = 'hidden';
			panel.querySelector('.plan-x').focus({ preventScroll: true });
		}
		if (first) greet();
		if (occ) {
			then(function () {
				if (!occChips) return;
				var o = OCCASIONS.filter(function (x) { return x.value === occ; })[0];
				if (!o) return;
				occChips.remove();
				me(o.label);
				occasion(o.value);
			});
		}
	}
	function close(silent) {
		if (!panel || panel.hidden) return;
		panel.hidden = true;
		document.documentElement.classList.remove('plan-open');
		document.documentElement.style.overflow = '';
		if (silent !== true && lastFocus && lastFocus.focus && document.contains(lastFocus)) lastFocus.focus({ preventScroll: true });
	}
	function restart() {
		gen++;
		queue = Promise.resolve();
		state = {};
		resume = null;
		occChips = null;
		log.innerHTML = '';
		greet();
	}

	document.addEventListener('click', function (e) {
		var t = e.target.closest('[data-plan-open]');
		if (!t) return;
		e.preventDefault();
		e.stopPropagation();
		open(t.getAttribute('data-plan-occasion'));
	}, true);

	/* ---------- Launcher + one gentle nudge ---------- */
	launcher = el('button', 'plan-launch', '<span class="plan-live" aria-hidden="true"></span>Get my price <small>60 sec</small>');
	launcher.type = 'button';
	launcher.setAttribute('data-plan-open', '');
	document.body.appendChild(launcher);

	function store(k, v) { try { if (v === undefined) return sessionStorage.getItem(k); sessionStorage.setItem(k, v); } catch (e) { return null; } }
	function hideTeaser(remember) {
		if (teaser) { teaser.remove(); teaser = null; }
		if (remember) store('gwh_plan_teased', '1');
	}
	if (!store('gwh_plan_teased')) {
		setTimeout(function () {
			if (store('gwh_plan_teased') || (panel && !panel.hidden) || mobile()) return;
			teaser = el('div', 'plan-teaser', '<button type="button" class="plan-teaser-open" data-plan-open>Planning a hen or stag? <strong>Get your exact price in 60 seconds.</strong></button>' +
				'<button type="button" class="plan-teaser-x" aria-label="Dismiss">×</button>');
			teaser.querySelector('.plan-teaser-x').addEventListener('click', function () { hideTeaser(true); });
			document.body.appendChild(teaser);
		}, 6000);
	}

	if (/^#plan$/.test(window.location.hash)) open();
	window.GWH_plan = open;
})();
