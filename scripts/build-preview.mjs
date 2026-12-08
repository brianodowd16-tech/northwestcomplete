// Builds preview/complete-preview.html: the real site in one self-contained file,
// with the API simulated in the browser so the whole booking flow can be tried anywhere.
import fs from 'fs';
const r = (p) => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');
let html = r('public/index.html');
const css = r('public/css/site.css').replace('.reveal{opacity:0;transform:translateY(28px);', '.reveal{');
const logo = 'data:image/svg+xml;base64,' + Buffer.from(r('public/brand/logo.svg')).toString('base64');
const catalog = r('public/js/catalog.js').replace(/^export /gm, '');
const app = r('public/js/app.js').replace(/^import .*$/m, '').replace('location.href = j.payUrl;', 'showConfirm(j);');
const shim = `
const DEMO_BOOKED = (() => { const out = {}; let s = 4242; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 400; i++) { const d = addDays(todayISO(), i); const v = rnd(); out[d] = v < 0.08 ? { am: 0, pm: 0 } : v < 0.2 ? { am: 1, pm: 1 } : v < 0.26 ? { am: 0, pm: 2 } : { am: 2, pm: 2 }; } return out; })();
const realFetch = window.fetch.bind(window);
window.fetch = async (url, opt = {}) => {
  const u = new URL(url, 'https://complete.holiday'), body = opt.body ? JSON.parse(opt.body) : {};
  const ok = (j, st = 200) => new Response(JSON.stringify(j), { status: st, headers: { 'content-type': 'application/json' } });
  await new Promise((res) => setTimeout(res, 120));
  if (u.pathname === '/api/availability') return ok({ today: todayISO(), dates: DEMO_BOOKED });
  if (u.pathname === '/api/quote') { const pct = ({ WELCOME10: 10, RETURN10: 10 })[String(body.promo || '').toUpperCase()] || 0; return ok({ ...quote(body.state, { promoPct: pct }), promoValid: !!pct }); }
  if (u.pathname === '/api/lead') return ok({ id: 'demo-lead' });
  if (u.pathname === '/api/enquiry') return ok({ ok: true });
  if (u.pathname === '/api/book') { const q = quote(body.state, {}); if (q.errors.length) return ok({ error: q.errors[0] }, 400); return ok({ ref: 'CH-' + Math.random().toString(36).slice(2, 8).toUpperCase(), token: 'demo', payUrl: '#' }); }
  if (u.pathname.startsWith('/api/')) return ok({ error: 'Not available in the preview' }, 404);
  return realFetch(url, opt);
};
function showConfirm(j) {
  const q = quote(S, { promoPct: promo.pct }); const o = document.getElementById('confirm');
  o.querySelector('[data-c=ref]').textContent = j.ref;
  o.querySelector('[data-c=what]').textContent = summarise(S);
  o.querySelector('[data-c=name]').textContent = D.name;
  o.querySelector('[data-c=total]').textContent = fmtEUR(q.total);
  o.querySelector('[data-c=dep]').textContent = fmtEUR(q.deposit);
  o.querySelector('[data-c=bal]').textContent = q.balance ? fmtEUR(q.balance) + ' due ' + q.balanceDueDate : 'Nothing further';
  o.hidden = false; o.querySelector('button').focus(); busy = false; render();
}
document.addEventListener('click', (e) => { if (e.target.closest('[data-close]')) document.getElementById('confirm').hidden = true; });
`;
const overlay = `<style>#confirm{position:fixed;inset:0;z-index:150;background:rgba(6,23,48,.72);display:grid;place-items:center;padding:16px}#confirm[hidden]{display:none}</style><div id="confirm" hidden role="dialog" aria-modal="true" aria-label="Booking confirmed">
<div class="summary" style="position:relative;top:0;max-width:440px;width:100%"><div class="pass"><span class="eyebrow" style="margin:0">Booking confirmed</span><h4 style="font-size:32px;margin-top:10px">You’re booked, <span data-c="name"></span>.</h4><div class="what" data-c="what"></div></div>
<div class="tear"><i></i></div><div class="stub"><ul class="lines"><li><span>Reference</span><span data-c="ref"></span></li><li><span>Total</span><span data-c="total"></span></li><li><span>Deposit paid</span><span data-c="dep"></span></li><li><span>Balance</span><span data-c="bal"></span></li></ul>
<p style="color:#9fb0c5;font-size:13.5px;margin:0 0 18px">In the live site, the guest pays on the myPOS card page, then receives a confirmation email, a calendar invite and a link to manage the booking. In this preview no card is charged.</p>
<button class="btn btn-gold noarrow" data-close style="width:100%">Close</button><div class="barcode"></div></div></div></div>`;
html = html
  .replace(/<title>[^<]*<\/title>/, '<title>complete. Malta charters</title>\n<meta name="claude:search" content="Website preview for a private dive, spearfishing and big-game fishing charter company in Malta with spa and five-star stays. Visitors browse charters, see a sea-temperature chart and book through a four-step flow with a live calendar, extras and a boarding-pass style quote. Deep navy and brass nautical-chart styling with an illustrated freediver and boat scene.">')
  .replace('<link rel="stylesheet" href="/css/site.css">', `<style>${css}</style>`)
  .replace(/<link rel="icon"[^>]*>/, `<link rel="icon" href="${logo}">`)
  .replaceAll('/brand/logo.svg', logo)
  .replaceAll('href="/manage"', 'href="#book"').replaceAll('href="/terms"', 'href="#faq"').replaceAll('href="/"', 'href="#"')
  .replace('<script type="module" src="/js/app.js"></script>', `${overlay}<script>{\n${catalog}\n${shim}\n${app}\n}</script>`);
fs.mkdirSync(new URL('../preview/', import.meta.url), { recursive: true });
fs.writeFileSync(new URL('../preview/complete-preview.html', import.meta.url), html);
console.log('preview/complete-preview.html', (html.length / 1024).toFixed(0) + ' KB');
