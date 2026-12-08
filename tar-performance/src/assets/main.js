// Booking: pick a service, pick a day, pay on myPOS. Prices come from the
// server (lib/catalogue.mjs); nothing typed here can change the amount.

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const euro = n => `€${Number(n).toFixed(2).replace(/\.00$/, '')}`;

function initBooking() {
  const dialog = $('#book-dialog');
  if (!dialog) return;
  const daysEl = $('[data-days]', dialog);
  const payBtn = $('[data-pay]', dialog);
  const status = $('[data-status]', dialog);
  let current = null;
  let day = null;

  const setStatus = msg => { status.textContent = msg; };

  function pick(btn) {
    $$('.day', daysEl).forEach(b => b.setAttribute('aria-checked', String(b === btn)));
    day = btn.dataset.date;
    payBtn.disabled = false;
    payBtn.textContent = `Pay ${euro(current.payNow)}${current.kind === 'deposit' ? ' deposit' : ''}`;
    setStatus('');
  }

  async function open(serviceId) {
    current = null;
    day = null;
    $('[data-name]', dialog).textContent = 'Loading…';
    $('[data-price]', dialog).textContent = '';
    daysEl.replaceChildren();
    payBtn.disabled = true;
    payBtn.textContent = 'Choose a day';
    setStatus('');
    if (!dialog.open) dialog.showModal();

    try {
      const res = await fetch(`/api/availability?service=${encodeURIComponent(serviceId)}`);
      if (!res.ok) throw new Error();
      const data = await res.json();
      current = data.service;
      $('[data-name]', dialog).textContent = current.name;
      $('[data-price]', dialog).textContent = current.kind === 'deposit'
        ? `${euro(current.payNow)} deposit now, balance on collection`
        : `${euro(current.payNow)}, paid now`;
      for (const d of data.days) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'day';
        b.dataset.date = d.date;
        b.setAttribute('role', 'radio');
        b.setAttribute('aria-checked', 'false');
        b.disabled = d.full;
        const [wd, ...rest] = d.label.split(' ');
        b.innerHTML = `<span>${wd.replace(',', '')}</span><strong>${rest.join(' ')}</strong>${d.full ? '<small>Full</small>' : ''}`;
        b.addEventListener('click', () => pick(b));
        daysEl.appendChild(b);
      }
      if (!data.days.some(d => !d.full)) setStatus('No free days in the next three weeks. Please call us.');
    } catch {
      $('[data-name]', dialog).textContent = 'Booking unavailable';
      setStatus('Please try again or call us.');
    }
  }

  async function pay() {
    if (!current || !day) return;
    payBtn.disabled = true;
    payBtn.textContent = 'Opening secure payment…';
    try {
      const res = await fetch('/api/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ service: current.id, day }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Something went wrong. Please try again.');

      const out = document.createElement('form');
      out.method = 'POST';
      out.action = data.action;
      out.acceptCharset = 'UTF-8';
      out.hidden = true;
      for (const [name, value] of data.fields) {
        const input = document.createElement('input');
        input.type = 'hidden';
        input.name = name;
        input.value = value;
        out.appendChild(input);
      }
      document.body.appendChild(out);
      out.submit();
    } catch (err) {
      setStatus(err.message);
      const id = current.id;
      await open(id); // refresh availability
      setStatus(err.message);
    }
  }

  $$('[data-service]').forEach(btn => btn.addEventListener('click', () => open(btn.dataset.service)));
  payBtn.addEventListener('click', pay);
  $('[data-close]', dialog).addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', e => { if (e.target === dialog) dialog.close(); });

  // Back button from the payment page restores the old page; close the dialog.
  window.addEventListener('pageshow', e => { if (e.persisted) dialog.close(); });
}

// Payment result pages show what was booked.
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

initBooking();
initResult();
