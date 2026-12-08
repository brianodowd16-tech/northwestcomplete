// Checkout with myPOS: one short details step in the drawer, then the browser
// goes to myPOS's hosted payment page with a form the server signed
// (server/app.mjs). Card details are only ever entered on myPOS's page.
// On return, the confirmation waits for myPOS's server-to-server
// confirmation before saying the order is paid.
//
// products.json -> checkout: { mode: "mypos", apiBase: "", orderPrefix: "SM",
//   fulfilment: [{ id, label, price, note?, address? }], previewOnly?: true }
// previewOnly (single-file previews) runs the whole flow and ends on a
// clearly labelled demo confirmation; nothing is sent and no payment is taken.

const DRAFT_KEY = 'showroom-checkout-details';
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function loadDraft() {
  try {
    return JSON.parse(localStorage.getItem(DRAFT_KEY) ?? '{}') ?? {};
  } catch {
    return {};
  }
}

function saveDraft(d) {
  try {
    localStorage.setItem(DRAFT_KEY, JSON.stringify(d));
  } catch {
    // a convenience only
  }
}

export function openDetails(app, ui) {
  const cfg = app.catalog.checkout ?? {};
  const { esc, money } = app;
  const options = cfg.fulfilment?.length ? cfg.fulfilment : [{ id: 'collect', label: 'Collect in store', price: 0 }];
  const d = loadDraft();
  const chosen = options.find((o) => o.id === d.fulfilment) ?? options[0];
  const subtotal = app.cart.total();
  const total = (o) => subtotal + (o.price ?? 0);

  ui.openDrawer(
    'Checkout',
    `<form class="checkout" id="checkoutForm" novalidate>
      <fieldset class="choice">
        <legend>Delivery</legend>
        ${options
          .map(
            (o) => `<label class="choice-option">
              <input type="radio" name="fulfilment" value="${esc(o.id)}" ${o.id === chosen.id ? 'checked' : ''}>
              <span class="choice-text"><strong>${esc(o.label)}</strong>${o.note ? `<small>${esc(o.note)}</small>` : ''}</span>
              <span class="choice-price">${o.price ? esc(money(o.price)) : 'Free'}</span>
            </label>`,
          )
          .join('')}
      </fieldset>

      <div class="field-row">
        <label class="field" for="ck-first"><span>First name</span><input id="ck-first" name="firstName" autocomplete="given-name" required value="${esc(d.firstName ?? '')}"></label>
        <label class="field" for="ck-last"><span>Last name</span><input id="ck-last" name="lastName" autocomplete="family-name" required value="${esc(d.lastName ?? '')}"></label>
      </div>
      <label class="field" for="ck-email"><span>Email for your receipt</span><input id="ck-email" name="email" type="email" inputmode="email" autocomplete="email" required value="${esc(d.email ?? '')}"></label>

      <div class="address" ${chosen.address ? '' : 'hidden'}>
        <label class="field" for="ck-address"><span>Address</span><input id="ck-address" name="address" autocomplete="street-address" value="${esc(d.address ?? '')}"></label>
        <div class="field-row">
          <label class="field" for="ck-city"><span>Town</span><input id="ck-city" name="city" autocomplete="address-level2" value="${esc(d.city ?? '')}"></label>
          <label class="field" for="ck-zip"><span>Post code</span><input id="ck-zip" name="zip" autocomplete="postal-code" value="${esc(d.zip ?? '')}"></label>
        </div>
      </div>

      <p class="form-error" id="ck-error" role="alert" hidden></p>
      <button type="submit" class="btn-primary wide pay-btn" id="ck-pay">
        <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path fill="currentColor" d="M12 2a5 5 0 0 0-5 5v3H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8a2 2 0 0 0-2-2h-1V7a5 5 0 0 0-5-5Zm-3 8V7a3 3 0 1 1 6 0v3H9Z"/></svg>
        <span id="ck-pay-label">Pay ${esc(money(total(chosen)))}</span>
      </button>
      <p class="secure-note">Secure card payment by myPOS. Your card details never touch this site.</p>
    </form>`,
  );

  const form = document.getElementById('checkoutForm');
  const err = document.getElementById('ck-error');
  const btn = document.getElementById('ck-pay');
  const label = document.getElementById('ck-pay-label');
  const current = () => options.find((o) => o.id === form.elements.fulfilment.value) ?? options[0];
  let busy = false;

  form.addEventListener('change', (e) => {
    if (e.target.name !== 'fulfilment') return;
    const o = current();
    form.querySelector('.address').hidden = !o.address;
    label.textContent = `Pay ${money(total(o))}`;
    err.hidden = true;
    form.querySelectorAll('[aria-invalid]').forEach((el) => el.removeAttribute('aria-invalid'));
  });

  const fail = (message, field) => {
    err.textContent = message;
    err.hidden = false;
    form.querySelectorAll('[aria-invalid]').forEach((el) => el.removeAttribute('aria-invalid'));
    if (field) {
      const el = form.elements[field];
      el.setAttribute('aria-invalid', 'true');
      el.focus();
    }
  };

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (busy) return;
    const data = Object.fromEntries(new FormData(form));
    for (const k of Object.keys(data)) data[k] = String(data[k]).trim();
    saveDraft(data);
    const o = current();
    if (!data.firstName) return fail('Please enter your first name.', 'firstName');
    if (!data.lastName) return fail('Please enter your last name.', 'lastName');
    if (!EMAIL.test(data.email)) return fail('Please enter a valid email address for your receipt.', 'email');
    if (o.address && !data.address) return fail('Please enter your delivery address.', 'address');
    if (o.address && !data.city) return fail('Please enter your town.', 'city');
    err.hidden = true;
    if (!app.cart.count()) return fail('Your cart is empty.');

    busy = true;
    btn.disabled = true;
    label.textContent = 'Opening secure payment…';

    if (cfg.previewOnly) {
      // Demo: walk through the whole flow without sending anything anywhere.
      setTimeout(() => showConfirmation(app, ui, { id: `${cfg.orderPrefix ?? 'ORD'}-DEMO`, demo: true, fulfilment: o, total: total(o), name: data.firstName }), 600);
      return;
    }

    try {
      const res = await fetch(`${cfg.apiBase ?? ''}/api/checkout`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tour: app.tourId,
          lines: app.cart.lines().map((l) => ({ sku: l.sku, qty: l.qty })),
          fulfilment: o.id,
          customer: { firstName: data.firstName, lastName: data.lastName, email: data.email, address: data.address, city: data.city, zip: data.zip },
        }),
      });
      const out = await res.json().catch(() => ({}));
      if (!res.ok || !out.action || !Array.isArray(out.fields)) throw new Error(out.error ?? 'Payment could not be started. Please try again.');
      // The signed fields go to myPOS exactly in the order the server signed them.
      const post = document.createElement('form');
      post.method = 'POST';
      post.action = out.action;
      post.target = '_top';
      for (const [name, value] of out.fields) {
        const input = document.createElement('input');
        input.type = 'hidden';
        input.name = name;
        input.value = value;
        post.append(input);
      }
      document.body.append(post);
      post.submit();
    } catch (e2) {
      busy = false;
      btn.disabled = false;
      label.textContent = `Pay ${money(total(o))}`;
      fail(navigator.onLine === false ? 'You appear to be offline. Check your connection and try again.' : e2.message);
    }
  });
}

function showConfirmation(app, ui, { id, demo, fulfilment, total, name }) {
  const { esc, money } = app;
  app.cart.clear();
  ui.openDrawer(
    demo ? 'Demo order' : 'Order placed',
    `<div class="confirmation">
      <div class="confirm-mark" aria-hidden="true"><svg viewBox="0 0 24 24" width="30" height="30"><path fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" d="m5 12.5 4.5 4.5L19 7.5"/></svg></div>
      <h2>${name ? `Thank you, ${esc(name)}` : 'Thank you'}</h2>
      <p id="order-status">${
        demo
          ? `This is a preview, so no payment was taken. On the live site, this step opens myPOS's secure card payment for ${esc(money(total))}.`
          : 'Confirming your payment…'
      }</p>
      <p class="order-ref">Order <strong>${esc(id)}</strong>${fulfilment ? ` · ${esc(fulfilment.label)}` : ''}</p>
      <button type="button" class="btn-primary wide" data-continue>Continue shopping</button>
    </div>`,
  );
}

// Called on load: shows the result when myPOS sends the shopper back.
export function handleReturn(app, ui) {
  const params = new URLSearchParams(location.search);
  const outcome = params.get('payment');
  if (!outcome) return;
  try {
    const url = new URL(location.href);
    ['payment', 'order'].forEach((k) => url.searchParams.delete(k));
    history.replaceState(null, '', url);
  } catch {
    // sandboxed frames may refuse
  }
  if (outcome === 'cancel') {
    ui.toast('Payment cancelled. Your cart is saved.');
    ui.openCart();
    return;
  }
  const id = params.get('order') ?? '';
  showConfirmation(app, ui, { id });
  const cfg = app.catalog.checkout ?? {};
  let tries = 0;
  const poll = async () => {
    const el = document.getElementById('order-status');
    if (!el) return;
    try {
      const res = await fetch(`${cfg.apiBase ?? ''}/api/orders/${encodeURIComponent(id)}`);
      const s = await res.json();
      if (s.status === 'paid') {
        el.textContent = s.fulfilment === 'collect' ? 'Payment confirmed. Your order will be ready to collect in store.' : 'Payment confirmed. We will be in touch about delivery.';
        return;
      }
    } catch {
      // keep trying for a little while
    }
    if (++tries < 15) setTimeout(poll, 2000);
    else el.textContent = 'Your payment is still being confirmed. Your receipt will arrive by email as soon as it is.';
  };
  poll();
}
