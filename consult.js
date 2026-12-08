// Brían's conversation: he answers, asks three things like a person would, remembers what was said,
// and writes a short personal note. The note and the visitor's words travel into the booking.
(() => {
  const box = document.getElementById("consult");
  if (!box) return;
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;

  const STEPS = [
    {
      id: "biz", ask: "Tell me about the business. What do you run?",
      options: ["Hotel or guesthouse", "Restaurant or bar", "Shop or retail", "Services or trades", "Something else"],
      reply: {
        "Hotel or guesthouse": "Hospitality is a world I know well. Bookings, tills, door access, accounts: a lot of systems that ought to talk to each other and rarely do.",
        "Restaurant or bar": "Tills, bookings, stock and rosters, all held together on a busy night. There is usually a lot of quiet waste in that.",
        "Shop or retail": "The shop floor, the online store and the accounts all need to agree on what is in stock. When they don't, someone ends up fixing it by hand.",
        "Services or trades": "When your name is on the work, every hour of admin is an hour you did not bill for.",
        "Something else": "Good. Whatever the trade, the pattern underneath tends to be the same.",
      },
    },
    {
      id: "size", ask: "And how many people are in the team?",
      options: ["Just me", "2 to 10", "11 to 50", "More than 50"],
      reply: {
        "Just me": "Then your time is the thing worth protecting.",
        "2 to 10": "Small enough to change quickly, big enough that the mess is now costing you.",
        "11 to 50": "At that size the same job is usually being done by three people in three ways.",
        "More than 50": "With a team that size, small leaks add up quickly.",
      },
    },
    {
      id: "when", ask: "Last one. How soon would you like this sorted?",
      options: ["This month", "Within three months", "No rush, just exploring"],
      reply: {
        "This month": "Understood. I'll keep that in mind when we find a time.",
        "Within three months": "That is enough time to do it properly.",
        "No rush, just exploring": "That's fine. A clear picture costs far less than guessing.",
      },
    },
  ];

  const FIRST = {
    connect: "I would start by mapping every place your information is typed in twice, then connect those systems so it is entered once.",
    see: "I would start by bringing your figures from the tills, bookings and accounts onto one screen you can read in a minute.",
    admin: "I would start by getting sales and payments into Xero on their own, so the month-end scramble stops being a scramble.",
    legacy: "I would start by listing what you run today, what is at risk, and what can safely stay as it is.",
    customers: "I would start by making sure no enquiry or booking is ever left waiting for a reply.",
    safe: "I would start by checking who can get into what, and whether your backups truly restore.",
  };

  let state = null, run = 0, timer = null;

  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text) n.textContent = text; return n; };
  const save = () => { try { sessionStorage.setItem("nwc_consult", JSON.stringify(state)); } catch { /* storage unavailable */ } };
  const wait = (ms) => new Promise((r) => { timer = setTimeout(r, reduce ? 0 : ms); });

  const brian = (text) => {
    const row = el("div", "msg msg--b");
    const img = document.createElement("img");
    img.src = "assets/team/brian.jpg"; img.alt = ""; img.width = 32; img.height = 32;
    row.append(img, el("p", "", text));
    box.append(row);
    return row;
  };
  const you = (text) => box.append(el("div", "msg msg--you", text));

  const options = (labels) => new Promise((resolve) => {
    const row = el("div", "consult__chips");
    labels.forEach((label) => {
      const b = el("button", "chip-btn", label);
      b.type = "button";
      b.addEventListener("click", () => { row.remove(); resolve(label); });
      row.append(b);
    });
    box.append(row);
    row.firstChild.focus({ preventScroll: true });
  });

  const note = () => {
    const wrap = el("div", "consult__note");
    const urgent = state.when === "This month";
    state.summary = `Problem: ${state.label}. Business: ${state.biz}. Team: ${state.size}. Timing: ${state.when}.`;
    save();
    if (window.nwcTrack) window.nwcTrack("consult_done");
    wrap.append(el("p", "", FIRST[state.key] || FIRST.legacy));
    wrap.append(el("p", "", "After that I would put it in writing: what you have, what it is costing you, and a fixed price to put it right. That is the audit. It is €1,000, and I take you through the findings myself."));
    wrap.append(el("p", "", urgent
      ? "You said this month, so choose the earliest time that suits you and I will work around it."
      : "If it feels right, you can book below. If you would rather think it over, there is no hurry."));
    wrap.append(el("p", "consult__sig", "Brían"));
    const cta = el("div", "reply__cta");
    const a = el("a", "btn", "Book my audit");
    a.href = "book-audit.html";
    a.addEventListener("click", () => window.nwcTrack && window.nwcTrack("click_audit"));
    cta.append(a);
    wrap.append(cta);
    const redo = el("button", "consult__redo", "Start this conversation again");
    redo.type = "button";
    redo.addEventListener("click", () => begin(state.key, state.label));
    wrap.append(redo);
    box.append(wrap);
  };

  const begin = async (key, label) => {
    const mine = ++run;
    clearTimeout(timer);
    state = { key, label };
    save();
    box.replaceChildren();
    for (const step of STEPS) {
      await wait(450);
      if (mine !== run) return;
      brian(step.ask);
      const pick = await options(step.options);
      if (mine !== run) return;
      state[step.id] = pick;
      save();
      you(pick);
      await wait(550);
      if (mine !== run) return;
      brian(step.reply[pick]);
    }
    await wait(700);
    if (mine !== run) return;
    note();
  };

  window.nwcConsult = {
    start: begin,
    reset() { run += 1; clearTimeout(timer); state = null; box.replaceChildren(); },
  };
})();
