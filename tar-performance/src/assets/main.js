// TAR Performance – site behaviour. Contact details and prices are set at build
// time from lib/business.mjs and lib/catalogue.mjs, not here.

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const euro = n => `€${Number(n).toFixed(2).replace(/\.00$/, '')}`;

function setStatus(form, msg) {
  const el = $('.form-status', form);
  el.textContent = msg;
  el.classList.toggle('error', Boolean(msg));
}

function markInvalid(form, names) {
  $$('input, select', form).forEach(el => {
    const bad = names.includes(el.name);
    el.classList.toggle('invalid', bad);
    el.setAttribute('aria-invalid', String(bad));
  });
  const first = names.length && form.elements[names[0]];
  if (first && first.focus) first.focus();
}

function missingFields(form, names) {
  return names.filter(n => {
    const v = String(form.elements[n]?.value || '').trim();
    if (n === 'email') return !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
    if (n === 'phone') return v.replace(/\D/g, '').length < 7;
    if (n === 'amount') return !(Number(v.replace(',', '.')) >= 1);
    return !v;
  });
}

function busy(form, on, label) {
  const btn = $('button[type="submit"]', form);
  if (on) {
    btn.dataset.label = btn.textContent;
    btn.textContent = label;
  } else if (btn.dataset.label) {
    btn.textContent = btn.dataset.label;
  }
  btn.disabled = on;
  form.classList.toggle('is-busy', on);
}

// Records the submission in Netlify Forms (the owner's inbox + email alert). Never blocks payment.
async function recordSubmission(form) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 5000);
  try {
    const res = await fetch('/', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(new FormData(form)),
      signal: ctrl.signal,
    });
    return res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

// Gets a signed myPOS request from the server, records the submission, then opens the payment page.
async function startPayment(form, payload) {
  const res = await fetch('/api/checkout', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || 'Something went wrong. Please try again or call us.');
    err.fields = data.fields || [];
    throw err;
  }

  form.elements.order_ref.value = data.orderId;
  if (form.elements.payment) form.elements.payment.value = `€${data.amount} online – awaiting myPOS confirmation`;
  await recordSubmission(form);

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
}

async function pay(form, payload) {
  busy(form, true, 'Opening secure payment…');
  try {
    await startPayment(form, payload);
  } catch (err) {
    busy(form, false);
    markInvalid(form, err.fields || []);
    setStatus(form, err.message);
  }
}

// Clear the red highlight as soon as a field is corrected.
document.addEventListener('input', e => {
  if (e.target.classList?.contains('invalid')) {
    e.target.classList.remove('invalid');
    e.target.setAttribute('aria-invalid', 'false');
  }
});

function initBookingForm() {
  const form = $('#booking-form');
  if (!form) return;
  const f = form.elements;
  const choice = $('.pay-choice', form);
  const button = $('button[type="submit"]', form);
  const allowLater = form.dataset.allowLater === 'true';

  const selected = () => f.service.selectedOptions[0];
  const amount = () => Number(selected()?.dataset.pay || 0);
  const payingNow = () => amount() > 0 && (!allowLater || f.pay_option.value === 'now');

  function refresh() {
    const deposit = selected()?.dataset.kind === 'deposit';
    choice.hidden = !(amount() > 0 && allowLater);
    $('[data-pay-now-label]', form).textContent = `Pay ${euro(amount())}${deposit ? ' deposit' : ''} now`;
    button.textContent = payingNow() ? `Book & pay ${euro(amount())}` : 'Send booking';
  }

  form.addEventListener('change', e => { if (e.target.name === 'service' || e.target.name === 'pay_option') refresh(); });
  $$('[data-service]').forEach(el => el.addEventListener('click', () => {
    f.service.value = el.dataset.service;
    refresh();
  }));
  refresh();

  form.addEventListener('submit', async e => {
    e.preventDefault();
    const missing = missingFields(form, ['service', 'name', 'phone', 'email']);
    markInvalid(form, missing);
    if (missing.length) return setStatus(form, 'Please fill in the highlighted fields.');
    setStatus(form, '');

    if (payingNow()) {
      return pay(form, {
        type: 'booking', service: f.service.value, name: f.name.value, email: f.email.value,
        phone: f.phone.value, date: f.date.value, notes: f.notes.value,
      });
    }

    busy(form, true, 'Sending…');
    f.payment.value = amount() > 0 ? 'Pay on collection' : 'No payment required';
    if (await recordSubmission(form)) {
      window.location.href = '/thanks/';
    } else {
      busy(form, false);
      setStatus(form, 'Sorry, that didn’t send. Please call us instead.');
    }
  });
}

function initBillForm() {
  const form = $('#bill-form');
  if (!form) return;
  const f = form.elements;

  // Pay-by-link: /?invoice=1042&amount=245.50#pay pre-fills the form – text it to customers.
  const q = new URLSearchParams(location.search);
  if (q.get('invoice')) f.invoice.value = q.get('invoice');
  if (q.get('amount')) f.amount.value = q.get('amount');
  if (q.get('invoice') || q.get('amount')) {
    $('#pay').scrollIntoView();
    f.name.focus({ preventScroll: true });
  }

  form.addEventListener('submit', e => {
    e.preventDefault();
    const missing = missingFields(form, ['invoice', 'amount', 'name', 'email']);
    markInvalid(form, missing);
    if (missing.length) return setStatus(form, 'Please fill in the highlighted fields.');
    setStatus(form, '');
    pay(form, { type: 'invoice', invoice: f.invoice.value, amount: f.amount.value, name: f.name.value, email: f.email.value });
  });
}

// Payment result pages show the order reference passed back from myPOS.
function initResult() {
  const ref = new URLSearchParams(location.search).get('ref');
  const line = $('[data-ref-line]');
  if (ref && line) {
    $('[data-ref]', line).textContent = ref;
    line.hidden = false;
  }
}

// Coming back from the payment page with the Back button restores the old page; reset it.
window.addEventListener('pageshow', e => {
  if (e.persisted) $$('form.is-busy').forEach(form => busy(form, false));
});

initBookingForm();
initBillForm();
initResult();
