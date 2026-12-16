// Service plan quotes (quote.html) and the plan version of the payment result page
// (payment-complete.html?ref=PLAN-...). Talks to api/quote.php and api/order-status.php.
(() => {
  const CONTACT = "hello@northwestcomplete.com";
  const params = new URLSearchParams(location.search);
  const ref = (params.get("ref") || "").toUpperCase();
  const $ = (id) => document.getElementById(id);
  const money = new Intl.NumberFormat("en-IE", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });
  const eur = (n) => money.format(n);
  const el = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  };
  const nextSteps = () => {
    const box = el("div", "quote-state");
    box.style.marginTop = "16px";
    box.appendChild(el("p", "", "What happens next:"));
    const ol = el("ol");
    ol.style.cssText = "margin:8px 0 0;padding-left:1.2em;display:grid;gap:6px";
    ol.appendChild(el("li", "", "You'll get a welcome email with a short setup questionnaire."));
    ol.appendChild(el("li", "", "Once it's back, Ibrahim's team will contact you to schedule your setup."));
    box.appendChild(ol);
    return box;
  };

  /* ---------- payment-complete.html for plan orders ---------- */
  const result = $("payment-result");
  if (result && /^PLAN-/.test(ref)) {
    result.id = "plan-result"; // script.js handles audit payments only
    const show = (state, eyebrow, title, text) => {
      result.dataset.state = state;
      $("result-eyebrow").textContent = eyebrow;
      $("result-title").textContent = title;
      $("result-text").textContent = text;
      const icon = result.querySelector(".result__icon");
      if (state !== "checking") icon.textContent = state === "paid" ? "✓" : "!";
      if (state !== "checking") $("result-actions").hidden = false;
    };
    const showRef = () => { $("result-ref").hidden = false; $("result-ref").textContent = `Reference: ${ref}`; };
    let tries = 0;
    const check = async () => {
      tries += 1;
      try {
        const res = await fetch(`api/order-status.php?ref=${encodeURIComponent(ref)}`, { cache: "no-store" });
        const data = await res.json();
        if (data.status === "paid") {
          showRef();
          show("paid", "Plan started", "Your plan has started.", data.amount === "€0"
            ? `Your audit credit covers the setup fee, so nothing was charged today. We've sent a confirmation to ${data.email}.`
            : `Thank you. We've received ${data.amount} and sent a confirmation to ${data.email}.`);
          $("result-text").after(nextSteps());
          return;
        }
        if (data.status === "unknown") {
          return show("unknown", "Plan", "We couldn't find this order.", `If you've paid, email ${CONTACT} and we'll sort it out.`);
        }
      } catch { /* keep trying */ }
      if (tries < 40) return setTimeout(check, 3000);
      showRef();
      show("pending", "Payment processing", "Your payment is still processing.",
        `We'll email you as soon as it's confirmed. If you don't hear from us within an hour, contact ${CONTACT}.`);
    };
    $("result-eyebrow").textContent = "Plan";
    check();
    return;
  }

  /* ---------- quote.html ---------- */
  const form = $("quote-form");
  if (!form) return;
  const token = params.get("t") || "";
  const body = $("q-body");
  const status = $("q-status");
  const button = $("q-pay");
  let quote = null;

  const headline = (eyebrow, title, lead) => {
    $("q-eyebrow").textContent = eyebrow;
    $("q-title").textContent = title;
    $("q-lead").textContent = lead;
  };
  const dateText = (iso) => new Date(`${iso.slice(0, 10)}T12:00:00Z`).toLocaleDateString("en-IE", { day: "numeric", month: "long", year: "numeric" });
  const option = () => form.querySelector("input[name=pay_option]:checked").value;

  const line = (label, value, cls) => {
    const row = el("div", `checkout__line${cls ? ` ${cls}` : ""}`);
    row.appendChild(el("span", "", label));
    row.appendChild(el("strong", "", value));
    return row;
  };

  const updateTotal = () => {
    const today = quote.pay_today[option()];
    $("q-total").querySelector("strong").textContent = eur(today);
    button.textContent = today > 0 ? `Accept and pay ${eur(today)} →` : "Accept and start my plan →";
  };

  const render = (q) => {
    quote = q;
    const f = q.figures;
    if (q.status === "paid") {
      headline("Plan started", "This quote is already accepted and paid.",
        `Your ${q.tier_name} plan has started. If you have any questions, reply to your quote email or email ${CONTACT}.`);
      $("q-lead").after(nextSteps());
      body.hidden = true;
      return;
    }
    const who = q.business ? `${q.name}, ${q.business}` : q.name;
    headline("Your quote", `Your ${q.tier_name} plan`, q.status === "accepted"
      ? `You accepted this quote on ${dateText(q.accepted_at)}. Complete payment below to start your plan.`
      : `Prepared for ${who}. Valid until ${dateText(q.valid_until)}.`);
    $("q-plan-eyebrow").textContent = `${q.tier_name} plan`;
    $("q-gets").textContent = `What's included: ${q.gets}.`;
    $("q-version").textContent = q.agreement_version;

    const fig = $("q-figures");
    fig.replaceChildren();
    fig.appendChild(line("Setup fee", eur(f.setup)));
    if (f.credit > 0) {
      fig.appendChild(line("Your audit credit", `-${eur(f.credit)}`));
      fig.appendChild(line("Setup after credit", eur(f.setup_after)));
    }
    fig.appendChild(line("Monthly fee", eur(f.monthly)));
    fig.appendChild(line(`Year 1, paying monthly`, eur(f.year_one)));
    fig.appendChild(line(`Year 1, paid upfront (${f.discount_pct}% off the monthly fees)`, eur(f.pay_in_full)));
    const total = line("Total today", "", "checkout__total");
    total.id = "q-total";
    fig.appendChild(total);
    $("q-founding").hidden = !q.founding;
    $("q-valid").textContent = `Minimum term ${f.term_months} months. Prices are fixed for the minimum term.`;

    $("opt-monthly-title").textContent = f.setup_after > 0 ? `Pay monthly: ${eur(q.pay_today.monthly)} today` : "Pay monthly: nothing to pay today";
    $("opt-monthly-text").textContent = f.setup_after > 0
      ? `The setup fee after your credit, then ${eur(f.monthly)} a month for at least ${f.term_months} months.`
      : `Your audit credit covers the setup fee. Then ${eur(f.monthly)} a month for at least ${f.term_months} months.`;
    $("opt-year-title").textContent = `Pay the year upfront: ${eur(q.pay_today.year)} today`;
    $("opt-year-text").textContent = `Setup plus your first ${f.term_months} months at ${f.discount_pct}% off. You save ${eur(f.saving)}.`;
    if (q.pay_option) {
      const pick = form.querySelector(`input[name=pay_option][value="${q.pay_option}"]`);
      if (pick) pick.checked = true;
    }
    $("q-cancelled").hidden = params.get("cancelled") !== "1";
    body.hidden = false;
    updateTotal();
  };

  const load = async () => {
    if (!/^QUOTE-/.test(ref) || !token) {
      headline("Your quote", "This link isn't complete.", `Please use the link in your quote email, or email ${CONTACT}.`);
      return;
    }
    try {
      const res = await fetch(`api/quote.php?ref=${encodeURIComponent(ref)}&t=${encodeURIComponent(token)}`, { cache: "no-store" });
      const data = await res.json();
      if (!data.ok) {
        const title = data.state === "expired" ? "This quote has expired." : "We couldn't open this quote.";
        headline("Your quote", title, data.error || `Please email ${CONTACT}.`);
        return;
      }
      render(data.quote);
    } catch {
      headline("Your quote", "We couldn't load your quote.", `Please check your connection and refresh the page, or email ${CONTACT}.`);
    }
  };

  form.addEventListener("change", (e) => { if (e.target.name === "pay_option" && quote) updateTotal(); });
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const accept = $("q-accept");
    accept.classList.toggle("is-invalid", !accept.checked);
    if (!accept.checked) {
      status.textContent = "Please tick the box to accept the service plan agreement.";
      status.classList.add("is-error");
      return;
    }
    button.disabled = true;
    status.classList.remove("is-error");
    status.textContent = quote.pay_today[option()] > 0 ? "Taking you to secure payment…" : "Starting your plan…";
    try {
      const res = await fetch("api/quote.php", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ref, t: token, accept: true, pay_option: option(), website: form.website.value }),
      });
      const data = await res.json();
      if (!data.ok) {
        if (data.quote) { render(data.quote); return; }
        throw new Error(data.error);
      }
      if (data.paid) { location.href = data.redirect; return; }
      const pay = document.createElement("form");
      pay.method = "post";
      pay.action = data.action;
      Object.entries(data.fields).forEach(([name, value]) => {
        const input = document.createElement("input");
        input.type = "hidden";
        input.name = name;
        input.value = value;
        pay.appendChild(input);
      });
      document.body.appendChild(pay);
      pay.submit();
    } catch (err) {
      status.textContent = err.message || `We couldn't start the payment. Please try again, or email ${CONTACT}.`;
      status.classList.add("is-error");
      button.disabled = false;
    }
  });
  load();
})();
