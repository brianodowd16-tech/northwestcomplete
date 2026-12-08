// Shown to visitors as a fallback if the form can't be sent.
const CONTACT_EMAIL = "hello@northwestcomplete.com";

document.documentElement.classList.add("js");

// Anonymous, cookie-free counters (honours Do Not Track).
(() => {
  const dnt = navigator.doNotTrack === "1" || window.doNotTrack === "1";
  let src = "direct";
  try { const u = JSON.parse(sessionStorage.getItem("nwc_utm") || "[]"); if (u.length) src = String(u[0]).slice(0, 40); } catch (e) {}
  const track = (e) => {
    if (dnt || !navigator.sendBeacon) return;
    const d = new FormData(); d.append("e", e); d.append("s", src);
    try { navigator.sendBeacon("/api/track.php", d); } catch (x) {}
  };
  window.nwcTrack = track;
  const p = location.pathname;
  if (p === "/" || /index\.html$/.test(p)) track("view_home");
  else if (/malta/.test(p)) track("view_malta");
  else if (/book-audit/.test(p)) track("view_booking");
  document.addEventListener("click", (ev) => { if (ev.target.closest && ev.target.closest('a[href*="book-audit"]')) track("click_audit"); });
})();


// Sticky nav background on scroll
const nav = document.querySelector(".nav");
const onScroll = () => nav.classList.toggle("is-scrolled", window.scrollY > 10);
onScroll();
window.addEventListener("scroll", onScroll, { passive: true });

// Mobile menu
const toggle = document.querySelector(".nav__toggle");
const menu = document.getElementById("mobile-menu");
const setMenu = (open) => {
  toggle.setAttribute("aria-expanded", String(open));
  toggle.setAttribute("aria-label", open ? "Close menu" : "Open menu");
  menu.hidden = !open;
};
toggle.addEventListener("click", () => setMenu(menu.hidden));
menu.addEventListener("click", (e) => { if (e.target.closest("a")) setMenu(false); });

// Reveal on scroll
const revealEls = document.querySelectorAll(".reveal");
if ("IntersectionObserver" in window) {
  const io = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      if (entry.isIntersecting) {
        entry.target.classList.add("is-visible");
        io.unobserve(entry.target);
      }
    });
  }, { threshold: 0.12, rootMargin: "0px 0px -40px 0px" });
  revealEls.forEach((el) => io.observe(el));
} else {
  revealEls.forEach((el) => el.classList.add("is-visible"));
}

// Cursor-follow glow on service cards
document.querySelectorAll(".card").forEach((card) => {
  card.addEventListener("pointermove", (e) => {
    const r = card.getBoundingClientRect();
    card.style.setProperty("--mx", `${e.clientX - r.left}px`);
    card.style.setProperty("--my", `${e.clientY - r.top}px`);
  });
});

// Contact details
document.querySelectorAll("[data-contact-email]").forEach((a) => {
  a.href = `mailto:${CONTACT_EMAIL}`;
  a.textContent = CONTACT_EMAIL;
});
document.getElementById("year").textContent = new Date().getFullYear();

// Audit checkout: send details to the server, then post the signed form to myPOS's payment page
const checkoutForm = document.getElementById("checkout-form");
if (checkoutForm) {
  const status = checkoutForm.querySelector(".form__status");
  const button = checkoutForm.querySelector('button[type="submit"]');
  if (new URLSearchParams(location.search).has("cancelled")) {
    status.textContent = "Payment cancelled. No money has been taken. You can try again whenever you're ready.";
  }
  if (new URLSearchParams(location.search).has("error")) {
    status.textContent = `We couldn't start the payment. Please try again, or email ${CONTACT_EMAIL}.`;
    status.classList.add("is-error");
  }
  // Carry Brían's consultation into the booking so nobody repeats themselves.
  try {
    const banner = document.getElementById("plan-banner");
    const notes = document.getElementById("co-notes");
    const c = JSON.parse(sessionStorage.getItem("nwc_consult") || "null");
    const said = sessionStorage.getItem("nwc_said") || "";
    if (c && c.summary) {
      if (notes && !notes.value) notes.value = c.summary + (said ? ` In their words: "${said}"` : "");
      if (banner) { banner.hidden = false; banner.innerHTML = ""; const s = document.createElement("strong"); s.textContent = "Brían's plan for you"; banner.append(s, document.createTextNode(c.summary)); }
    } else if (banner) {
      banner.hidden = false;
      banner.innerHTML = 'Not sure this is the right first step? <a href="index.html#welcome">Tell Brían what you need</a>. It takes about a minute.';
    }
  } catch { /* storage unavailable */ }

  checkoutForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    let valid = true;
    checkoutForm.querySelectorAll("[required]").forEach((field) => {
      const ok = field.type === "checkbox" ? field.checked : field.value.trim() !== "" && field.checkValidity();
      field.classList.toggle("is-invalid", !ok);
      if (!ok) valid = false;
    });
    if (!valid) {
      status.textContent = "Please enter your name and email, and tick the box to agree.";
      status.classList.add("is-error");
      return;
    }
    addSource(checkoutForm);
    button.disabled = true;
    status.classList.remove("is-error");
    status.textContent = "Taking you to secure payment…";
    try {
      const res = await fetch(checkoutForm.action, {
        method: "POST",
        body: new FormData(checkoutForm),
        headers: { "X-Requested-With": "fetch" },
      });
      const data = await res.json();
      if (!data.ok) throw new Error(data.message);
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
      status.textContent = err.message || `We couldn't start the payment. Please try again, or email ${CONTACT_EMAIL}.`;
      status.classList.add("is-error");
      button.disabled = false;
    }
  });
}

// Payment result: poll the server until myPOS confirms the payment
const result = document.getElementById("payment-result");
if (result) {
  const ref = new URLSearchParams(location.search).get("ref") || "";
  const $ = (id) => document.getElementById(id);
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
        return show("paid", "Payment received", "Your audit is booked.",
          `Thanks! We've received ${data.amount} and sent a confirmation to ${data.email} with your next steps for scheduling the audit.`);
        if (data.booking_url && /^https:\/\//.test(data.booking_url)) {
          const a = document.createElement("a");
          a.className = "btn btn-primary"; a.href = data.booking_url; a.textContent = "Choose your audit time";
          (document.querySelector("#pay-status") || document.querySelector("main")).appendChild(a);
        }
      }
      if (data.status === "failed") {
        return show("failed", "Payment not completed", "Your payment didn't go through.",
          "No money has been taken. You can try again, or contact us if the problem continues.");
      }
      if (data.status === "unknown") {
        return show("unknown", "Payment", "We couldn't find this booking.",
          `If you've paid, email ${CONTACT_EMAIL} with your name and we'll sort it out.`);
      }
    } catch { /* keep trying */ }
    if (tries < 40) return setTimeout(check, 3000);
    showRef();
    show("pending", "Payment processing", "Your payment is still processing.",
      `We'll email you as soon as it's confirmed. If you don't hear from us within an hour, contact ${CONTACT_EMAIL}.`);
  };
  if (ref) check();
  else show("unknown", "Payment", "We couldn't find this booking.", `If you've paid, email ${CONTACT_EMAIL} and we'll sort it out.`);
}
