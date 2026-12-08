// The online sales assistant: the first thing a visitor sees. It works out
// what they need and recommends real products, each one a tap away in the 360
// tour or straight into the cart.
//
// Answers come from, in order:
//   1. Claude via the viewer's own account, inside a Claude artifact (`sample`);
//   2. the shop's server (/api/consult) on the live site;
//   3. the guided assistant in consultant-brain.js, which needs no AI.
// Whatever answers, products are checked against the real catalogue.

import { OPENING_CHIPS, cleanAnswer, guidedAnswer, modelInput, parseJsonReply } from './consultant-brain.js';

const OFF_CODES = new Set(['not_granted', 'sampling_disabled', 'not_declared', 'capability_disabled', 'capability_removed']);

export function initConsultant(app, ui) {
  const cfg = app.catalog.consultant ?? {};
  const { esc, money } = app;
  const $ = (id) => document.getElementById(id);
  const panel = $('consultant');
  const log = $('consultantLog');
  const chipsEl = $('consultantChips');
  const form = $('consultantForm');
  const input = $('consultantInput');
  const openBtn = $('consultantOpen');

  const turns = []; // what the model sees: {role, content}
  const guided = { need: null, budget: null, shown: [] };
  let aiOff = false;
  let busy = false;
  let ctl = null;

  // Inside a Claude viewer `claude.use` exists; it resolves null where AI can't run.
  const samplePromise = typeof window.claude?.use === 'function' ? window.claude.use('sample').catch(() => null) : Promise.resolve(null);
  let sampleWait = 4000;
  const waitFor = (p, ms) => Promise.race([p, new Promise((r) => setTimeout(() => r(undefined), ms))]);

  // ---------- open / close ----------

  function setOpen(open) {
    panel.hidden = !open;
    openBtn.hidden = open;
    document.body.classList.toggle('consulting', open);
    ui.refreshBars?.();
    if (open && matchMedia('(min-width: 641px)').matches) input.focus({ preventScroll: true });
  }
  $('consultantMin').addEventListener('click', () => setOpen(false));
  openBtn.addEventListener('click', () => setOpen(true));
  app.openConsultant = () => setOpen(true);

  // ---------- rendering ----------

  function scroll() {
    log.scrollTop = log.scrollHeight;
  }

  function bubble(role, text) {
    const el = document.createElement('div');
    el.className = `msg msg-${role}`;
    el.textContent = text;
    log.append(el);
    scroll();
    return el;
  }

  function productCards(skus) {
    const items = skus.map((s) => app.products.get(s)).filter(Boolean);
    if (!items.length) return;
    const row = document.createElement('div');
    row.className = 'recs';
    for (const p of items) {
      const card = document.createElement('div');
      card.className = 'rec';
      card.innerHTML = `
        ${p.image ? `<img src="${esc(app.asset(p.image))}" alt="" loading="lazy" onerror="this.remove()">` : ''}
        <div class="rec-body">
          <strong>${esc(p.name)}</strong>
          <span class="rec-price">${esc(money(p.price))}</span>
          <div class="rec-actions">
            <button type="button" class="rec-see" data-see="${esc(p.sku)}">See it</button>
            <button type="button" class="rec-add" data-add-rec="${esc(p.sku)}" ${p.inStock === false ? 'disabled' : ''}>Add</button>
          </div>
        </div>`;
      row.append(card);
    }
    log.append(row);
    scroll();
  }

  function setChips(list) {
    const chips = [...list];
    if (app.cart.count() && !chips.includes('Checkout')) chips.push('Checkout');
    chipsEl.replaceChildren(
      ...chips.slice(0, 5).map((c) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = c === 'Checkout' ? 'chip chip-cta' : 'chip';
        b.textContent = c === 'Checkout' ? `Checkout · ${money(app.cart.total())}` : c;
        b.dataset.chip = c;
        return b;
      }),
    );
  }

  function typing() {
    const el = document.createElement('div');
    el.className = 'msg msg-assistant typing';
    el.setAttribute('aria-label', 'Assistant is typing');
    el.innerHTML = '<span></span><span></span><span></span>';
    log.append(el);
    scroll();
    return el;
  }

  // ---------- answering ----------

  async function askAI() {
    if (aiOff) return null;
    // 1. Claude through the viewer's account (artifact previews).
    // The viewer answers use() quickly; if it hasn't after the first wait, stop delaying replies.
    const sample = await waitFor(samplePromise, sampleWait);
    if (sample === undefined) sampleWait = 300;
    if (sample === null && !cfg.endpoint) aiOff = true;
    if (sample) {
      ctl = new AbortController();
      try {
        const raw = await sample.json(modelInput(app.catalog, app.tour, turns), { modelTier: 'quick', cache: false, signal: ctl.signal });
        return cleanAnswer(raw, app.catalog);
      } catch (e) {
        if (OFF_CODES.has(e?.code)) aiOff = true;
        return null;
      }
    }
    // 2. The shop's own server (live site).
    if (cfg.endpoint) {
      try {
        const res = await fetch(`${app.catalog.checkout?.apiBase ?? ''}${cfg.endpoint}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ tour: app.tourId, messages: turns.slice(-16) }),
        });
        if (res.status === 503 || res.status === 404) aiOff = true;
        if (!res.ok) return null;
        return cleanAnswer(await res.json(), app.catalog);
      } catch {
        return null;
      }
    }
    return null;
  }

  async function send(text) {
    const t = String(text ?? '').trim().slice(0, 400);
    if (!t || busy) return;
    if (t === 'Checkout') {
      if (!matchMedia('(min-width: 641px)').matches) setOpen(false);
      ui.openCart();
      return;
    }
    busy = true;
    form.querySelector('button').disabled = true;
    bubble('user', t);
    turns.push({ role: 'user', content: t });
    chipsEl.replaceChildren();
    const dots = typing();

    let answer = await askAI();
    if (!answer) {
      answer = guidedAnswer(guided, t, app.catalog);
      // Keep the guided assistant's picture of the visitor in step with the chat.
    }
    dots.remove();
    bubble('assistant', answer.reply);
    productCards(answer.products);
    setChips(answer.chips.length ? answer.chips : ['Show me more', 'Something different']);
    const names = answer.products.map((s) => app.products.get(s)?.name).filter(Boolean);
    turns.push({ role: 'assistant', content: names.length ? `${answer.reply} (Recommended: ${answer.products.join(', ')})` : answer.reply });
    busy = false;
    form.querySelector('button').disabled = false;
  }

  // ---------- events ----------

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const v = input.value;
    input.value = '';
    send(v);
  });
  chipsEl.addEventListener('click', (e) => {
    const b = e.target.closest('[data-chip]');
    if (b) send(b.dataset.chip);
  });
  log.addEventListener('click', (e) => {
    const see = e.target.closest('[data-see]');
    const add = e.target.closest('[data-add-rec]');
    if (see) {
      if (!matchMedia('(min-width: 641px)').matches) setOpen(false);
      app.goToProduct(see.dataset.see);
    }
    if (add) {
      const p = app.products.get(add.dataset.addRec);
      const added = app.cart.add(p.sku, 1);
      add.textContent = added ? 'Added ✓' : 'In cart';
      add.disabled = true;
      ui.toast(added ? `${p.name} added` : `Only ${p.maxQty} available`, { action: 'Checkout', onAction: ui.openCart });
      setChips([...chipsEl.querySelectorAll('[data-chip]')].map((c) => c.dataset.chip).filter((c) => c !== 'Checkout'));
    }
  });
  app.cart.subscribe(() => {
    const current = [...chipsEl.querySelectorAll('[data-chip]')].map((c) => c.dataset.chip).filter((c) => c !== 'Checkout');
    if (current.length || app.cart.count()) setChips(current);
  });

  // ---------- first impression ----------

  bubble('assistant', cfg.greeting ?? `Hi, welcome to ${app.tour.name}! I'm the shopping assistant. Tell me what you're looking for and I'll find it for you.`);
  setChips(OPENING_CHIPS);
  setOpen(true);
}
