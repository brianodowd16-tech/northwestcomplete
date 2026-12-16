// Systems self-check: score in the browser, then email the full results via api/self-check.php.
// Language: ?lang= first, then the browser's languages, else English. Strings live in self-check[.<lang>].json.
(async () => {
  const quiz = document.getElementById("sc-quiz");
  if (!quiz) return;
  const LANGS = ["en", "de", "fr", "es", "it"];
  const list = document.getElementById("sc-list");
  const progress = document.getElementById("sc-progress");
  const result = document.getElementById("sc-result");
  const form = document.getElementById("sc-form");
  const status = form.querySelector(".form__status");
  const switcher = document.getElementById("sc-lang");
  const fmt = (s, v) => s.replace(/\{(\w+)\}/g, (m, k) => (k in v ? v[k] : m));
  const esc = (s) => String(s).replace(/[&<>"]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[ch]));
  const track = (ev) => { try { window.nwcTrack && window.nwcTrack(ev); } catch (x) {} };

  const pick = () => {
    const q = (new URLSearchParams(location.search).get("lang") || "").toLowerCase();
    if (LANGS.includes(q)) return q;
    for (const l of navigator.languages || [navigator.language || ""]) {
      const p = String(l).slice(0, 2).toLowerCase();
      if (LANGS.includes(p)) return p;
    }
    return "en";
  };
  const load = async (l) => (await fetch(l === "en" ? "self-check.json" : `self-check.${l}.json`, { cache: "no-cache" })).json();

  let lang, data, ui, qs, scored = null;
  const answers = () => qs.map((_, i) => (quiz.querySelector(`input[name="a${i}"]:checked`) || {}).value || "");

  const renderQuestions = () => {
    const keep = qs && list.children.length ? answers() : [];
    qs = data.questions;
    list.innerHTML = qs.map((q, i) => `
      <li class="sc__q" data-i="${i}"><p id="q${i}">${esc(q.q)}</p>
        <div class="sc__opts" role="radiogroup" aria-labelledby="q${i}">
          <label><input type="radio" name="a${i}" value="y"${keep[i] === "y" ? " checked" : ""}><span>${esc(ui.yes)}</span></label>
          <label><input type="radio" name="a${i}" value="n"${keep[i] === "n" ? " checked" : ""}><span>${esc(ui.no)}</span></label>
        </div></li>`).join("");
    progress.textContent = fmt(ui.progress, { n: answers().filter(Boolean).length, total: qs.length });
  };

  const renderResult = () => {
    if (!scored) return;
    const { score, a } = scored;
    const band = data.bands.find((b) => score >= b.min);
    document.getElementById("sc-score").textContent = score;
    document.getElementById("sc-band").textContent = band.title;
    document.getElementById("sc-next").textContent = band.next;
    const gaps = qs.filter((_, i) => a[i] === "n");
    document.getElementById("sc-gaps").innerHTML = gaps.length
      ? `<h3>${esc(ui.where_start)}</h3>` + gaps.slice(0, 3).map((g) => `<div class="sc__gap"><strong>${esc(g.area)}</strong><span>${esc(g.fix)}</span></div>`).join("")
        + (gaps.length > 3 ? `<p class="sc__muted">${esc(fmt(ui.more, { n: gaps.length - 3 }))}</p>` : "")
      : "";
  };

  const apply = async (l) => {
    let d;
    try { d = await load(l); } catch (e) { if (l === "en") throw e; l = "en"; d = await load(l); }
    lang = l; data = d; ui = d.ui;
    document.documentElement.lang = l === "en" ? "en-IE" : l;
    document.title = ui.page_title;
    document.querySelector('meta[name="description"]').content = ui.description;
    document.querySelectorAll("[data-i18n]").forEach((el) => { el.textContent = ui[el.dataset.i18n]; });
    document.querySelectorAll("[data-i18n-html]").forEach((el) => { el.innerHTML = ui[el.dataset.i18nHtml]; });
    switcher.querySelectorAll("a").forEach((a) => {
      if (a.hreflang === l) a.setAttribute("aria-current", "true"); else a.removeAttribute("aria-current");
    });
    switcher.setAttribute("aria-label", ui.lang_label);
    renderQuestions();
    renderResult();
  };

  try { await apply(pick()); }
  catch (e) { list.innerHTML = '<li class="sc__q"><p>Sorry, the self-check could not load. Please refresh, or email hello@northwestcomplete.com.</p></li>'; return; }

  switcher.addEventListener("click", async (e) => {
    const a = e.target.closest("a[hreflang]");
    if (!a) return;
    e.preventDefault();
    const url = new URL(location.href);
    url.searchParams.set("lang", a.hreflang);
    history.replaceState(null, "", url);
    try { await apply(a.hreflang); } catch (x) { location.href = url; }
  });

  quiz.addEventListener("change", (e) => {
    progress.textContent = fmt(ui.progress, { n: answers().filter(Boolean).length, total: qs.length });
    const li = e.target.closest(".sc__q"); if (li) li.classList.remove("is-missing");
  });

  quiz.addEventListener("submit", (e) => {
    e.preventDefault();
    const a = answers();
    const missing = a.map((v, i) => (v ? -1 : i)).filter((i) => i >= 0);
    if (missing.length) {
      missing.forEach((i) => list.children[i].classList.add("is-missing"));
      progress.textContent = fmt(ui.missing, { q: missing[0] + 1, left: missing.length });
      list.children[missing[0]].scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }
    scored = { a, score: a.filter((v) => v === "y").length };
    renderResult();
    quiz.hidden = true;
    result.hidden = false;
    result.focus();
    result.scrollIntoView({ behavior: "smooth", block: "start" });
    track("selfcheck_done");
  });

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    let ok = true;
    form.querySelectorAll("[required]").forEach((el) => {
      const bad = el.type === "checkbox" ? !el.checked : !el.value.trim() || (el.type === "email" && !/^\S+@\S+\.\S+$/.test(el.value));
      el.classList.toggle("is-invalid", bad); if (bad) ok = false;
    });
    if (!ok) { status.textContent = ui.fill_fields; status.classList.add("is-error"); return; }
    const fd = new FormData(form);
    fd.append("answers", scored.a.join(""));
    fd.append("lang", lang);
    try { const u = JSON.parse(sessionStorage.getItem("nwc_utm") || "[]"); fd.append("source", u.length ? String(u[0]) : "direct"); } catch (x) { fd.append("source", "direct"); }
    const btn = form.querySelector('button[type="submit"]'); btn.disabled = true;
    status.classList.remove("is-error"); status.textContent = ui.sending;
    try {
      const res = await fetch(form.action, { method: "POST", body: fd });
      const out = await res.json().catch(() => ({}));
      if (!res.ok || !out.ok) throw new Error(out.error || "");
      form.hidden = true;
      document.getElementById("sc-done").hidden = false;
      track("lead_created");
    } catch (err) {
      // Server messages are in English; other languages get the translated general message.
      status.textContent = lang === "en" && err.message ? `${err.message} Please try again, or email hello@northwestcomplete.com.` : ui.error;
      status.classList.add("is-error"); btn.disabled = false;
    }
  });
})();
