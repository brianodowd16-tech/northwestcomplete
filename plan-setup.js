// Plan setup questionnaire: build the form from plan-setup.json (only the fields for the plan's tier),
// save progress on this device, prefill from the server, and submit to api/plan-setup.php.
(async () => {
  const form = document.getElementById("pa-form");
  if (!form) return;
  const msg = document.getElementById("pa-msg");
  const done = document.getElementById("pa-done");
  const holder = document.getElementById("pa-sections");
  const status = form.querySelector(".form__status");
  const params = new URLSearchParams(location.search);
  const ref = (params.get("ref") || "").toUpperCase();
  const t = params.get("t") || "";
  const KEY = `nwc_plansetup_${ref}`;
  const API = "api/plan-setup.php";
  const EMAIL = "hello@northwestcomplete.com";
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const say = (text) => { msg.hidden = false; msg.innerHTML = `<p>${text}</p>`; };

  if (!ref || !t) { say(`This page needs the link from your welcome email. Can't find it? Email <a href="mailto:${EMAIL}">${EMAIL}</a>.`); return; }

  let spec, info;
  try {
    const [s, i] = await Promise.all([
      fetch("plan-setup.json", { cache: "no-cache" }).then((r) => r.json()),
      fetch(`${API}?ref=${encodeURIComponent(ref)}&t=${encodeURIComponent(t)}`, { cache: "no-store" }).then(async (r) => ({ status: r.status, ...(await r.json().catch(() => ({}))) })),
    ]);
    spec = s; info = i;
  } catch (e) { say(`Sorry, the form could not load. Please refresh, or email <a href="mailto:${EMAIL}">${EMAIL}</a>.`); return; }
  if (!info.ok) { say(esc(info.error || "Sorry, something went wrong. Please refresh.")); return; }

  const forTier = (f) => !f.tiers || f.tiers.includes(info.tier_id);
  spec.sections = spec.sections.map((s) => ({ ...s, fields: s.fields.filter(forTier) })).filter((s) => s.fields.length);
  const fields = spec.sections.flatMap((s) => s.fields);
  const lead = document.getElementById("pa-lead");
  if (lead && info.tier_name) lead.textContent = `A few details so we can start setting up your ${info.tier_name} plan${info.business ? ` for ${info.business}` : ""}: who we work with, the access to arrange, and what we must not disrupt. Your answers save on this device as you go, so you can come back later.`;
  const label = (f, forId) => `<span>${esc(f.label)}${f.required ? ' <span class="pa__req" aria-hidden="true">*</span>' : ""}${f.hint ? `<br><span class="pa__hint">${esc(f.hint)}</span>` : ""}</span>`;
  const listRow = (f) => `<div class="pa__row">${f.columns.map((c) => `<input data-col="${c.id}" maxlength="${c.max || 200}" placeholder="${esc(c.placeholder || c.label)}" aria-label="${esc(c.label)}">`).join("")}</div>`;
  const control = (f) => {
    const common = `name="${f.id}" id="pa-${f.id}"${f.required ? " required" : ""}`;
    if (f.type === "list") return `<div>${label(f)}<div class="pa__list" data-list="${f.id}">${listRow(f).repeat(f.rows || 3)}</div><button type="button" class="btn btn--ghost btn--sm pa__add" data-add="${f.id}" style="margin-top:10px">${esc(f.add_label || "Add another")}</button></div>`;
    if (f.type === "textarea") return `<label>${label(f)}<textarea ${common} rows="3" maxlength="${f.max || 1200}"></textarea></label>`;
    if (f.type === "select") return `<label>${label(f)}<select ${common}><option value="">Choose…</option>${f.options.map((o) => `<option>${esc(o)}</option>`).join("")}</select></label>`;
    const type = f.type === "number" ? 'type="text" inputmode="numeric"' : `type="${f.type}"`;
    return `<label>${label(f)}<input ${type} ${common} maxlength="${f.max || 200}"></label>`;
  };
  holder.innerHTML = spec.sections.map((s) => `<fieldset class="pa__section"><legend>${esc(s.title)}</legend>${s.intro ? `<p class="pa__intro">${esc(s.intro)}</p>` : ""}${s.fields.map(control).join("")}</fieldset>`).join("");

  const read = () => {
    const a = {};
    fields.forEach((f) => {
      if (f.type === "list") {
        a[f.id] = [...form.querySelectorAll(`[data-list="${f.id}"] .pa__row`)].map((row) => Object.fromEntries([...row.querySelectorAll("input")].map((i) => [i.dataset.col, i.value]))).filter((r) => Object.values(r).some((v) => v.trim()));
      } else a[f.id] = form.elements[f.id].value;
    });
    return a;
  };
  const fill = (a) => {
    fields.forEach((f) => {
      const v = a[f.id];
      if (v == null) return;
      if (f.type === "list") {
        if (!Array.isArray(v) || !v.length) return;
        const box = form.querySelector(`[data-list="${f.id}"]`);
        box.innerHTML = listRow(f).repeat(Math.max(v.length + 1, f.rows || 3));
        v.forEach((r, n) => box.children[n].querySelectorAll("input").forEach((i) => { i.value = r[i.dataset.col] || ""; }));
      } else form.elements[f.id].value = v;
    });
  };

  // Server answers first, then this device's newer draft, then the prefill (plan, systems for the tier, audit answers) for empty fields.
  let local = null;
  try { local = JSON.parse(localStorage.getItem(KEY) || "null"); } catch (x) { /* storage unavailable */ }
  if (info.answers) fill(info.answers);
  if (local && local.answers && (!info.updated_at || Date.parse(local.saved) > Date.parse(info.updated_at))) fill(local.answers);
  Object.entries(info.prefill || {}).forEach(([k, v]) => {
    const f = fields.find((x) => x.id === k);
    if (!f) return;
    if (f.type === "list") { if (!read()[k].length) fill({ [k]: v }); }
    else if (form.elements[k] && !form.elements[k].value) form.elements[k].value = v;
  });
  if (form.elements.timezone && !form.elements.timezone.value) {
    try { form.elements.timezone.value = Intl.DateTimeFormat().resolvedOptions().timeZone || ""; } catch (x) { /* ignore */ }
  }

  let timer;
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify({ saved: new Date().toISOString(), answers: read() })); } catch (x) { /* storage full or blocked */ } };
  form.addEventListener("input", (e) => { e.target.classList.remove("is-invalid"); clearTimeout(timer); timer = setTimeout(save, 400); });
  form.addEventListener("click", (e) => {
    const id = e.target.dataset && e.target.dataset.add;
    if (!id) return;
    const f = fields.find((x) => x.id === id);
    const box = form.querySelector(`[data-list="${id}"]`);
    if (box.children.length >= (f.max_rows || 40)) return;
    box.insertAdjacentHTML("beforeend", listRow(f));
    box.lastElementChild.querySelector("input").focus();
  });

  const showDone = () => { form.hidden = true; msg.hidden = true; done.hidden = false; done.focus(); };
  document.getElementById("pa-edit").addEventListener("click", () => { done.hidden = true; form.hidden = false; form.scrollIntoView({ behavior: "smooth" }); });

  msg.hidden = true;
  if (info.updated_at && !(local && Date.parse(local.saved) > Date.parse(info.updated_at))) showDone(); else form.hidden = false;

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    let first = null;
    form.querySelectorAll("[required]").forEach((el) => {
      const bad = !el.value.trim() || (el.type === "email" && !/^\S+@\S+\.\S+$/.test(el.value));
      el.classList.toggle("is-invalid", bad);
      if (bad && !first) first = el;
    });
    if (first) {
      status.textContent = "Please fill in the highlighted fields.";
      status.classList.add("is-error");
      first.focus();
      return;
    }
    save();
    const btn = form.querySelector('button[type="submit"]');
    btn.disabled = true;
    status.classList.remove("is-error");
    status.textContent = "Sending…";
    try {
      const res = await fetch(API, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ref, t, website: form.elements.website.value, answers: read() }) });
      const out = await res.json().catch(() => ({}));
      if (!res.ok || !out.ok) throw new Error(out.error || "Something went wrong.");
      try { localStorage.removeItem(KEY); } catch (x) { /* ignore */ }
      status.textContent = "";
      showDone();
    } catch (err) {
      status.textContent = `${err.message} Your answers are saved on this device. Please try again, or email ${EMAIL}.`;
      status.classList.add("is-error");
    } finally { btn.disabled = false; }
  });
})();
