// Systems self-check: score in the browser, then email the full results via api/self-check.php.
(async () => {
  const quiz = document.getElementById("sc-quiz");
  if (!quiz) return;
  const list = document.getElementById("sc-list");
  const progress = document.getElementById("sc-progress");
  const result = document.getElementById("sc-result");
  const form = document.getElementById("sc-form");
  const status = form.querySelector(".form__status");
  let data;
  try { data = await (await fetch("self-check.json", { cache: "no-cache" })).json(); }
  catch (e) { list.innerHTML = '<li class="sc__q"><p>Sorry, the self-check could not load. Please refresh, or email hello@northwestcomplete.com.</p></li>'; return; }
  const qs = data.questions;

  list.innerHTML = qs.map((q, i) => `
    <li class="sc__q" data-i="${i}"><p id="q${i}">${q.q}</p>
      <div class="sc__opts" role="radiogroup" aria-labelledby="q${i}">
        <label><input type="radio" name="a${i}" value="y"><span>Yes</span></label>
        <label><input type="radio" name="a${i}" value="n"><span>No</span></label>
      </div></li>`).join("");

  const answers = () => qs.map((_, i) => (quiz.querySelector(`input[name="a${i}"]:checked`) || {}).value || "");
  quiz.addEventListener("change", (e) => {
    const n = answers().filter(Boolean).length;
    progress.textContent = `${n} of ${qs.length} answered`;
    const li = e.target.closest(".sc__q"); if (li) li.classList.remove("is-missing");
  });

  const track = (ev) => { try { window.nwcTrack && window.nwcTrack(ev); } catch (x) {} };

  quiz.addEventListener("submit", (e) => {
    e.preventDefault();
    const a = answers();
    const missing = a.map((v, i) => (v ? -1 : i)).filter((i) => i >= 0);
    if (missing.length) {
      missing.forEach((i) => list.children[i].classList.add("is-missing"));
      progress.textContent = `Please answer question ${missing[0] + 1} (${missing.length} left).`;
      list.children[missing[0]].scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }
    const score = a.filter((v) => v === "y").length;
    const band = data.bands.find((b) => score >= b.min);
    document.getElementById("sc-score").textContent = score;
    document.getElementById("sc-band").textContent = band.title;
    document.getElementById("sc-next").textContent = band.next;
    const gaps = qs.filter((_, i) => a[i] === "n");
    document.getElementById("sc-gaps").innerHTML = gaps.length
      ? `<h3>Where to start</h3>` + gaps.slice(0, 3).map((g) => `<div class="sc__gap"><strong>${g.area}</strong><span>${g.fix}</span></div>`).join("")
        + (gaps.length > 3 ? `<p class="sc__muted">Plus ${gaps.length - 3} more in your emailed results.</p>` : "")
      : "";
    quiz.hidden = true;
    result.hidden = false;
    result.focus();
    result.scrollIntoView({ behavior: "smooth", block: "start" });
    track("consult_done");
  });

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    let ok = true;
    form.querySelectorAll("[required]").forEach((el) => {
      const bad = el.type === "checkbox" ? !el.checked : !el.value.trim() || (el.type === "email" && !/^\S+@\S+\.\S+$/.test(el.value));
      el.classList.toggle("is-invalid", bad); if (bad) ok = false;
    });
    if (!ok) { status.textContent = "Please fill in the highlighted fields."; status.classList.add("is-error"); return; }
    const fd = new FormData(form);
    fd.append("answers", answers().join(""));
    try { const u = JSON.parse(sessionStorage.getItem("nwc_utm") || "[]"); fd.append("source", u.length ? String(u[0]) : "direct"); } catch (x) { fd.append("source", "direct"); }
    const btn = form.querySelector("button"); btn.disabled = true;
    status.classList.remove("is-error"); status.textContent = "Sending…";
    try {
      const res = await fetch(form.action, { method: "POST", body: fd });
      const out = await res.json().catch(() => ({}));
      if (!res.ok || !out.ok) throw new Error(out.error || "Something went wrong.");
      form.hidden = true;
      document.getElementById("sc-done").hidden = false;
      track("lead_created");
    } catch (err) {
      status.textContent = `${err.message} Please try again, or email hello@northwestcomplete.com.`;
      status.classList.add("is-error"); btn.disabled = false;
    }
  });
})();
