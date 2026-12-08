// Prices shown here are for display; the server prices every payment itself.

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const euro = n => `€${Number(n).toLocaleString('en-GB', { maximumFractionDigits: 2 })}`;
const fmtDate = iso => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

async function api(url, body) {
  const res = await fetch(url, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : undefined);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || 'Something went wrong. Please try again.'), { status: res.status, data });
  return data;
}

// Sends the browser to the myPOS payment page with the server-signed fields.
function submitToMyPos({ action, fields }) {
  const form = document.createElement('form');
  form.method = 'POST';
  form.action = action;
  form.acceptCharset = 'UTF-8';
  form.hidden = true;
  for (const [name, value] of fields) {
    const input = document.createElement('input');
    input.type = 'hidden';
    input.name = name;
    input.value = value;
    form.appendChild(input);
  }
  document.body.appendChild(form);
  form.submit();
}

// ---------- Day picker dialog (single visits and member bookings) ----------
const picker = (() => {
  const dialog = $('#book-dialog');
  if (!dialog) return null;
  const daysEl = $('[data-days]', dialog);
  const btn = $('[data-pay]', dialog);
  const status = $('[data-status]', dialog);
  let state = {};

  const setStatus = msg => { status.textContent = msg || ''; };

  function renderDays(days) {
    daysEl.replaceChildren();
    for (const d of days) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'day';
      b.dataset.date = d.date;
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-checked', 'false');
      b.disabled = d.full;
      const [wd, ...rest] = d.label.split(' ');
      const w = document.createElement('span');
      w.textContent = wd;
      const s = document.createElement('strong');
      s.textContent = rest.join(' ');
      b.append(w, s);
      if (d.full) b.append(Object.assign(document.createElement('small'), { textContent: 'Full' }));
      b.addEventListener('click', () => {
        $$('.day', daysEl).forEach(x => x.setAttribute('aria-checked', String(x === b)));
        state.day = d.date;
        btn.disabled = false;
        btn.textContent = state.confirmLabel;
        setStatus('');
      });
      daysEl.appendChild(b);
    }
    if (!days.some(d => !d.full)) setStatus('No free days in the next three weeks. Please call.');
  }

  function open({ title, price, days, confirmLabel, secure, onConfirm }) {
    state = { confirmLabel, onConfirm, day: null };
    $('[data-name]', dialog).textContent = title;
    $('[data-price]', dialog).textContent = price || '';
    $('[data-secure]', dialog).hidden = !secure;
    btn.disabled = true;
    btn.textContent = 'Choose a day';
    setStatus('');
    renderDays(days || []);
    if (!dialog.open) dialog.showModal();
  }

  btn.addEventListener('click', async () => {
    if (!state.day) return;
    btn.disabled = true;
    btn.textContent = 'One moment…';
    try {
      await state.onConfirm(state.day);
    } catch (err) {
      setStatus(err.message);
      btn.disabled = false;
      btn.textContent = state.confirmLabel;
    }
  });
  $('[data-close]', dialog).addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', e => { if (e.target === dialog) dialog.close(); });
  window.addEventListener('pageshow', e => { if (e.persisted) dialog.close(); });

  return { open, close: () => dialog.close(), setStatus };
})();

// ---------- Single visits ----------
function initServices() {
  $$('[data-service]').forEach(el => el.addEventListener('click', async () => {
    try {
      const { service, days } = await api(`/api/availability?service=${encodeURIComponent(el.dataset.service)}`);
      const amount = euro(service.payNow);
      picker.open({
        title: service.name,
        price: service.kind === 'deposit' ? `${amount} deposit, balance on collection` : amount,
        days,
        secure: true,
        confirmLabel: `Pay ${amount}`,
        onConfirm: async day => submitToMyPos(await api('/api/checkout', { service: service.id, day })),
      });
    } catch (err) {
      alert(err.message);
    }
  }));
}

// ---------- Memberships ----------
function initPlans() {
  const data = $('#pricing');
  if (!data) return;
  const pricing = JSON.parse(data.textContent);
  const choice = { cars: 1, billing: 'month' };
  const invite = new URLSearchParams(location.search).get('invite');
  let invited = false;

  const round10 = n => Math.round(n / 10) * 10;
  function price(plan) {
    const monthly = round10(plan.monthly * (1 + pricing.extraCarShare * (choice.cars - 1)));
    const recurring = choice.billing === 'year' ? monthly * pricing.annualMonths : monthly;
    const discount = invited ? round10(monthly * pricing.friendDiscount) : 0;
    return { monthly, recurring, first: recurring - discount };
  }

  function render() {
    for (const card of $$('[data-plan]')) {
      const plan = pricing.plans[card.dataset.plan];
      const p = price(plan);
      const year = choice.billing === 'year';
      $('[data-amount]', card).textContent = euro(p.recurring);
      $('[data-per]', card).textContent = year ? '/ year' : '/ month';
      const cars = `${choice.cars} car${choice.cars > 1 ? 's' : ''}`;
      $('[data-sub]', card).textContent = [cars, year ? `${euro(p.monthly)} a month` : 'billed monthly', invited ? `first payment ${euro(p.first)}` : '']
        .filter(Boolean).join(' · ');
      for (const li of $$('[data-include]', card)) {
        const n = Number(li.dataset.perCar) * choice.cars;
        const name = pricing.services[li.dataset.include].toLowerCase();
        li.textContent = `${n} ${name}${n > 1 && !name.endsWith('s') ? 's' : ''} a month`;
      }
    }
  }

  for (const [sel, keyName, cast] of [['[data-cars]', 'cars', Number], ['[data-billing]', 'billing', String]]) {
    const group = $(sel);
    $$('button', group).forEach(b => b.addEventListener('click', () => {
      $$('button', group).forEach(x => x.setAttribute('aria-checked', String(x === b)));
      choice[keyName] = cast(b.dataset.value);
      render();
    }));
  }

  $$('[data-join]').forEach(btn => btn.addEventListener('click', async () => {
    const label = btn.textContent;
    btn.disabled = true;
    btn.textContent = 'One moment…';
    try {
      submitToMyPos(await api('/api/checkout', { plan: btn.dataset.join, ...choice, invite: invited ? invite : undefined }));
    } catch (err) {
      alert(err.message);
      btn.disabled = false;
      btn.textContent = label;
    }
  }));
  window.addEventListener('pageshow', e => {
    if (e.persisted) $$('[data-join]').forEach(b => { b.disabled = false; b.textContent = 'Join'; });
  });

  render();
  if (invite) {
    api(`/api/invite?invite=${encodeURIComponent(invite)}`).then(r => {
      invited = r.valid;
      $('[data-invite-banner]').hidden = !invited;
      render();
    }).catch(() => {});
  }
}

// ---------- Member page ----------
function initMember() {
  const root = $('[data-member]');
  if (!root) return;
  const q = new URLSearchParams(location.search);
  const m = q.get('m');
  if (q.get('welcome')) $('[data-welcome]').hidden = false;
  let tries = 0;

  const STATUS = { active: 'Active', cancelled: 'Cancelled', past_due: 'Payment due', ended: 'Ended' };

  function render(v) {
    $('[data-loading]').hidden = true;
    root.hidden = false;
    $('[data-status]', root).textContent = v.status === 'cancelled' ? `Cancelled · ends ${fmtDate(v.renews)}` : STATUS[v.status];
    $('[data-plan]', root).textContent = v.plan.name;
    $('[data-meta]', root).textContent = [
      `${v.cars} car${v.cars > 1 ? 's' : ''}`,
      `${euro(v.recurring)} / ${v.billing === 'year' ? 'year' : 'month'}`,
      v.status === 'active' ? `renews ${fmtDate(v.renews)}` : '',
      v.cardLast4 ? `card •••• ${v.cardLast4}` : '',
    ].filter(Boolean).join(' · ');

    const credits = $('[data-credits]', root);
    credits.replaceChildren(...v.credits.map(c => {
      const li = document.createElement('li');
      const name = Object.assign(document.createElement('span'), { textContent: c.name });
      const left = Object.assign(document.createElement('small'), { textContent: c.left > c.of ? `${c.left} left · ${c.left - c.of} bonus` : `${c.left} of ${c.of} left` });
      const b = Object.assign(document.createElement('button'), { type: 'button', className: 'btn btn-line btn-sm', textContent: 'Book' });
      b.disabled = !(c.left > 0) || (v.status !== 'active' && v.status !== 'cancelled');
      b.addEventListener('click', () => picker.open({
        title: c.name,
        price: 'Included in your membership',
        days: v.days?.[c.id] || [],
        confirmLabel: 'Confirm',
        onConfirm: async day => {
          const next = await api('/api/member/book', { m, service: c.id, day });
          picker.close();
          load(next);
        },
      }));
      const text = document.createElement('div');
      text.append(name, left);
      li.append(text, b);
      return li;
    }));

    const bookings = $('[data-bookings]', root);
    bookings.replaceChildren(...(v.bookings.length ? v.bookings : [null]).map(b => {
      const li = document.createElement('li');
      li.textContent = b ? `${b.label} · ${b.service}` : 'Nothing booked.';
      return li;
    }));

    const inviteWrap = $('[data-invite]', root);
    inviteWrap.hidden = !v.invite;
    if (v.invite) {
      $('[data-invite-url]', root).value = v.invite;
      $('[data-referrals]', root).textContent = v.referrals ? `${v.referrals} friend${v.referrals > 1 ? 's' : ''} joined.` : '';
    }

    $('[data-cancel-wrap]', root).hidden = !(v.status === 'active' || v.status === 'past_due');
  }

  // Re-fetches including the day lists (POST responses omit them).
  async function load(prefetched) {
    try {
      const v = await api(`/api/member?m=${encodeURIComponent(m)}`);
      render(v);
    } catch (err) {
      if (err.data?.error === 'pending' && tries++ < 15) return setTimeout(load, 2000);
      $('[data-loading]').hidden = true;
      $('[data-error]').hidden = false;
      $('[data-error-text]').textContent = err.data?.error === 'pending'
        ? 'Your payment is still being confirmed. Refresh in a minute.'
        : err.message;
    }
    return prefetched;
  }

  $('[data-copy]', root).addEventListener('click', async e => {
    const url = $('[data-invite-url]', root).value;
    if (navigator.share) {
      try { await navigator.share({ title: 'Complete Performance', url }); return; } catch { /* fall back to copy */ }
    }
    await navigator.clipboard?.writeText(url);
    e.target.textContent = 'Copied';
  });

  $('[data-cancel]', root).addEventListener('click', async () => {
    if (!confirm('Cancel your membership? No further payments will be taken.')) return;
    try {
      await api('/api/member/cancel', { m });
      load();
    } catch (err) {
      alert(err.message);
    }
  });

  load();
}

// ---------- Payment result pages ----------
function initResult() {
  const q = new URLSearchParams(location.search);
  for (const el of $$('[data-q]')) {
    const v = q.get(el.dataset.q);
    if (v) {
      el.textContent = v;
      el.closest('[data-show-if]')?.removeAttribute('hidden');
    }
  }
}

initServices();
initPlans();
initMember();
initResult();
