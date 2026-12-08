// Online sales consultant: after a visitor picks (or types) their problem, Brían asks three
// quick questions, writes a short plan, and carries it into the booking form.
(() => {
  const box = document.getElementById("consult");
  if (!box) return;

  const QUESTIONS = [
    { id: "biz", q: "What kind of business is it?", a: ["Hotel or guesthouse", "Restaurant or bar", "Shop or retail", "Services or trades", "Something else"] },
    { id: "size", q: "How many people work in it?", a: ["Just me", "2 to 10", "11 to 50", "More than 50"] },
    { id: "when", q: "How soon do you want this sorted?", a: ["This month", "Within three months", "Just exploring"] },
  ];

  const FIRST = {
    connect: "I'd start by mapping every place your information is typed in twice.",
    see: "I'd start by pulling your figures from tills, bookings and accounts onto one screen.",
    admin: "I'd start by sending sales and payments into Xero on their own.",
    legacy: "I'd start by listing what you run today, what is at risk, and what can stay.",
    customers: "I'd start by making sure no enquiry or booking goes unanswered.",
    safe: "I'd start by checking who can get into what, and whether your backups really restore.",
  };

  let state = null;

  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text) n.textContent = text; return n; };
  const save = () => { try { sessionStorage.setItem("nwc_consult", JSON.stringify(state)); } catch { /* storage unavailable */ } };

  const ask = (i) => {
    box.replaceChildren();
    if (i >= QUESTIONS.length) return plan();
    const { id, q, a } = QUESTIONS[i];
    const wrap = el("div", "consult__step");
    wrap.append(el("p", "consult__q", q));
    const row = el("div", "consult__chips");
    a.forEach((label) => {
      const b = el("button", "chip-btn", label);
      b.type = "button";
      b.addEventListener("click", () => { state[id] = label; save(); ask(i + 1); });
      row.append(b);
    });
    wrap.append(row, el("p", "consult__prog", `Question ${i + 1} of ${QUESTIONS.length}`));
    box.append(wrap);
    if (i > 0) wrap.querySelector(".chip-btn").focus({ preventScroll: true });
  };

  const plan = () => {
    const urgent = state.when === "This month";
    state.summary = `Problem: ${state.label}. Business: ${state.biz}. Team: ${state.size}. Timing: ${state.when}.`;
    save();
    if (window.nwcTrack) window.nwcTrack("consult_done");
    const wrap = el("div", "consult__plan");
    wrap.append(el("p", "answer__label", "Your plan"));
    const people = state.size === "Just me" ? "one person" : state.size.toLowerCase() + " people";
    wrap.append(el("h3", "consult__title", `For a ${state.biz.toLowerCase()} with ${people}`));
    const list = el("ol", "consult__steps");
    [
      FIRST[state.key] || FIRST.legacy,
      "The €1,000 systems audit gives you the full picture, a costed roadmap and a fixed price for the fix.",
      urgent ? "You asked for this month, so I'll hold the earliest slot for you." : "I'll walk you through the findings myself, in plain English.",
    ].forEach((t) => list.append(el("li", "", t)));
    const cta = el("div", "reply__cta");
    const a = el("a", "btn", "Book my audit · €1,000 →");
    a.href = "book-audit.html";
    a.addEventListener("click", () => window.nwcTrack && window.nwcTrack("click_audit"));
    cta.append(a);
    const redo = el("button", "consult__redo", "Change my answers");
    redo.type = "button";
    redo.addEventListener("click", () => ask(0));
    wrap.append(list, cta, el("p", "reply__note", "Fixed price. Pay securely by card. Your confirmation, invoice and preparation notes arrive automatically."), redo);
    box.append(wrap);
  };

  window.nwcConsult = {
    start(key, label) { state = { key, label }; save(); ask(0); },
    reset() { state = null; box.replaceChildren(); },
  };
})();
