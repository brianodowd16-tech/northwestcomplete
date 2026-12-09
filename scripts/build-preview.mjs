// Builds preview/complete-preview.html: the real site in one self-contained file. The API, the
// myPOS page, the guest booking page and the owner view are simulated in the browser
// (scripts/preview-layer.js), so the whole automated journey can be tried anywhere.
import fs from 'fs';
const r = (p) => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');
let html = r('public/index.html');
const css = r('public/css/site.css') + `
#pv{position:fixed;inset:0;z-index:150;display:grid;place-items:center;padding:16px}#pv[hidden]{display:none}
.pv-back{position:absolute;inset:0;background:rgba(7,26,51,.72)}
.pv-sheet{position:relative;background:var(--paper);color:var(--ink);width:min(680px,100%);max-height:calc(100svh - 32px);overflow:auto;padding:clamp(22px,4vw,40px);box-shadow:0 30px 80px rgba(0,0,0,.35)}
.pv-x{position:absolute;right:10px;top:8px;width:44px;height:44px;border:0;background:none;font-size:28px;cursor:pointer;color:var(--mute)}
.pv-sheet h3{font-size:clamp(28px,4vw,36px);margin:0 0 6px}.pv-sheet h4{font:400 22px var(--display);margin:28px 0 8px;padding-top:20px;border-top:1px solid var(--line)}
.pv-k{font-size:14px;font-weight:600;color:var(--brass);margin:0 0 6px}.pv-sub{color:var(--mute);font-size:15.5px;margin:0 0 12px}
.pv-note{background:#efe9dd;padding:12px 14px;font-size:14.5px;margin:16px 0}
.pv-row{display:flex;gap:10px;flex-wrap:wrap;align-items:flex-end;margin-top:14px}
.pv-msg{color:var(--err);font-size:15px;min-height:1.2em;margin:12px 0 0}
.pv-ok{background:#e4f0e9;color:#1f5c40;padding:12px 14px;margin:0 0 18px;font-weight:600;font-size:15px}
.pv-dl{display:grid;grid-template-columns:auto minmax(0,1fr);gap:8px 20px;margin:16px 0;font-size:15.5px}.pv-dl dt{color:var(--mute)}.pv-dl dd{margin:0;text-align:right}
.pv-ex{display:grid;gap:8px}
.pv-danger{color:var(--err)!important;box-shadow:inset 0 0 0 1px var(--err)!important}.btn-dark.pv-danger{background:var(--err);color:#fff!important}
.pv-copy{width:100%;min-height:96px;margin-top:10px;font:14px var(--sans);padding:10px;border:1px solid var(--line)}
.pv-list{display:grid;gap:8px;margin-top:12px}.pv-item{display:block;text-align:left;width:100%;border:1px solid var(--line);background:#fff;padding:14px 16px;cursor:pointer}.pv-item:hover{border-color:var(--navy)}.pv-item b{display:block;font-weight:600}.pv-item span{font-size:14px;color:var(--mute)}
.pv-kpi{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:10px;margin:16px 0}.pv-kpi div{background:#fff;border:1px solid var(--line);padding:12px 14px}.pv-kpi small{display:block;color:var(--mute);font-size:13px}.pv-kpi b{font:400 24px var(--display);white-space:nowrap}
.pv-scroll{overflow-x:auto}.pv-t{width:100%;border-collapse:collapse;font-size:14px}.pv-t th,.pv-t td{text-align:left;padding:8px 6px;border-bottom:1px solid var(--line);white-space:nowrap}.pv-t th{color:var(--mute);font-weight:600}.pv-t .r{text-align:right}
.pv-mail{list-style:none;padding:0;margin:0;font-size:14px}.pv-mail li{display:grid;grid-template-columns:118px 170px minmax(0,1fr);gap:14px;padding:7px 0;border-bottom:1px solid var(--line)}.pv-mail li span{overflow-wrap:anywhere}.pv-mail li span:first-child{color:var(--mute)}
@media(max-width:600px){.pv-mail li{grid-template-columns:minmax(0,1fr)}.pv-mail li{gap:0}}
.pv-foot{margin-top:24px;font-size:14px}
.pv-pill{position:fixed;left:16px;bottom:16px;z-index:45;background:var(--abyss);color:var(--chart);border:1px solid rgba(243,239,230,.25);padding:10px 14px;font:600 13.5px var(--sans);cursor:pointer}@media(max-width:700px){.pv-pill{display:none}}
@media(max-width:1020px){.pv-pill{bottom:84px}@media(max-width:700px){.pv-pill{display:none}}}`;
const logo = 'data:image/svg+xml;base64,' + Buffer.from(r('public/brand/logo.svg')).toString('base64');
const catalog = r('public/js/catalog.js').replace(/^export /gm, '');
const layer = r('scripts/preview-layer.js');
const consult = `const { mountConsultant } = (() => {\n${r('public/js/consultant.js').replace(/^import .*$/gm, '').replace(/^export /gm, '')}\nreturn { mountConsultant };\n})();`;
const app0 = r('public/js/app.js').replaceAll("'/img/", "'img/");
const app = app0.replace(/^import .*$/gm, '').replace('location.href = j.payUrl;', 'PV.startPay(j);').replaceAll('<a href="/terms">', '<a href="#" data-open="terms">');
if (!app.includes('PV.startPay(j);')) throw new Error('payment hook not found in app.js');
html = html
  .replace(/<title>[^<]*<\/title>/, '<title>complete. Malta trips</title>\n<meta name="claude:search" content="Interactive website preview where visitors first plan with Brían through his written questions (free text or quick answers), getting a day-by-day plan and one all-in price, for owner-run private dive and fishing trips in Malta and Gozo aimed at CEOs, founders and their friends or teams. One to four nights, six-figure pricing that updates as visitors choose a trip, a boat up to a 45m superyacht, an occasion and extras. Live calendar, simulated card payment, self-service booking page and an owner view of bookings and automated emails. Navy, ivory and brass styling with full-bleed photographs of Gozo, Comino and Valletta.">')
  .replace('<link rel="stylesheet" href="/css/site.css">', `<style>${css}</style>`)
  .replace(/<link rel="icon"[^>]*>/, `<link rel="icon" href="${logo}">`)
  .replaceAll('/brand/logo.svg', logo)
  .replaceAll('"/img/', '"img/')
  .replaceAll('href="/manage"', 'href="#" data-open="mine"').replaceAll('href="/terms"', 'href="#" data-open="terms"').replaceAll('href="/"', 'href="#"')
  .replace('<div class="legal">', '<div class="legal"><button class="linkbtn" style="color:inherit" data-open="owner">Owner view (preview)</button>')
  .replace('<script type="module" src="/js/app.js"></script>', `<button class="pv-pill" data-open="owner">Owner view</button><script>{\n${catalog}\n${layer}\n${consult}\n${app}\n}</script>`);
fs.mkdirSync(new URL('../preview/', import.meta.url), { recursive: true });
fs.writeFileSync(new URL('../preview/complete-preview.html', import.meta.url), html);
fs.writeFileSync(new URL('../preview/index.html', import.meta.url), html);
fs.mkdirSync(new URL('../preview/img/', import.meta.url), { recursive: true });
for (const f of fs.readdirSync(new URL('../public/img/', import.meta.url))) fs.copyFileSync(new URL('../public/img/' + f, import.meta.url), new URL('../preview/img/' + f, import.meta.url));
console.log('preview/complete-preview.html', (html.length / 1024).toFixed(0) + ' KB');
