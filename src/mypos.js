// myPOS Checkout (IPC v1.4) — hosted card page.
// Request: all param values joined with "-", base64-encoded, signed RSA-SHA256 with the
// merchant private key; signature base64-encoded into `Signature`.
// Notify: myPOS POSTs IPCPurchaseNotify to URL_Notify, signed the same way with the myPOS
// public certificate; we verify and reply "OK".
// Verify against the myPOS developer portal + sandbox before going live (see README).

const enc = new TextEncoder();
const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const pemBody = (pem) => unb64(pem.replace(/-----[^-]+-----/g, '').replace(/\s+/g, ''));
const base64Utf8 = (s) => b64(enc.encode(s));

// --- minimal DER helpers (PKCS#1 → PKCS#8, X.509 cert → SPKI) ---
function derLen(n) {
  if (n < 128) return [n];
  const out = []; while (n) { out.unshift(n & 255); n >>= 8; }
  return [0x80 | out.length, ...out];
}
const derSeq = (...parts) => { const body = parts.flatMap((p) => [...p]); return Uint8Array.from([0x30, ...derLen(body.length), ...body]); };
function readTLV(buf, off) {
  let len = buf[off + 1], hdr = 2;
  if (len & 0x80) { const n = len & 0x7f; len = 0; for (let i = 0; i < n; i++) len = len * 256 + buf[off + 2 + i]; hdr += n; }
  return { tag: buf[off], start: off, hdr, len, end: off + hdr + len };
}
function pkcs1to8(pkcs1) {
  const version = [0x02, 0x01, 0x00];
  const algo = derSeq([0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x01], [0x05, 0x00]);
  const oct = Uint8Array.from([0x04, ...derLen(pkcs1.length), ...pkcs1]);
  return derSeq(version, algo, oct);
}
function certToSpki(der) {
  const cert = readTLV(der, 0);
  const tbs = readTLV(der, cert.start + cert.hdr);
  let p = tbs.start + tbs.hdr;
  const fields = [];
  while (p < tbs.end) { const t = readTLV(der, p); fields.push(t); p = t.end; }
  const i = fields[0].tag === 0xa0 ? 6 : 5; // [0]version, serial, sigAlg, issuer, validity, subject, spki
  return der.slice(fields[i].start, fields[i].end);
}

const ALG = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' };
async function privateKey(pem) {
  let der = pemBody(pem);
  if (/BEGIN RSA PRIVATE KEY/.test(pem)) der = pkcs1to8(der);
  return crypto.subtle.importKey('pkcs8', der, ALG, false, ['sign']);
}
async function publicKey(pem) {
  let der = pemBody(pem);
  if (/BEGIN CERTIFICATE/.test(pem)) der = certToSpki(der);
  return crypto.subtle.importKey('spki', der, ALG, false, ['verify']);
}

export const myposEnabled = (env) => Boolean(env.MYPOS_SID && env.MYPOS_PRIVATE_KEY);

/** Build the ordered, signed parameter list for a hosted IPCPurchase. */
export async function purchaseParams(env, { orderId, amount, booking, description, okUrl, cancelUrl, notifyUrl }) {
  const [first, ...rest] = (booking.name || '').trim().split(/\s+/);
  const amt = (amount / 100).toFixed(2);
  const params = [
    ['IPCmethod', 'IPCPurchase'],
    ['IPCVersion', '1.4'],
    ['IPCLanguage', 'EN'],
    ['SID', env.MYPOS_SID],
    ['walletnumber', env.MYPOS_WALLET],
    ['Amount', amt],
    ['Currency', 'EUR'],
    ['OrderID', orderId],
    ['URL_OK', okUrl],
    ['URL_Cancel', cancelUrl],
    ['URL_Notify', notifyUrl],
    ['CardTokenRequest', '0'],
    ['KeyIndex', String(env.MYPOS_KEY_INDEX || 1)],
    ['PaymentParametersRequired', '3'], // 3 = myPOS page asks only for card details
    ['customeremail', booking.email || ''],
    ['customerphone', booking.phone || ''],
    ['customerfirstnames', first || ''],
    ['customerfamilyname', rest.join(' ') || first || ''],
    ['Note', description.slice(0, 200)],
    ['CartItems', '1'],
    ['Article_1', description.slice(0, 100)],
    ['Quantity_1', '1'],
    ['Price_1', amt],
    ['Currency_1', 'EUR'],
    ['Amount_1', amt],
  ];
  const data = enc.encode(base64Utf8(params.map(([, v]) => v).join('-')));
  const sig = await crypto.subtle.sign(ALG, await privateKey(env.MYPOS_PRIVATE_KEY), data);
  params.push(['Signature', b64(sig)]);
  return params;
}

/** Verify a myPOS-signed POST (notify / OK redirect). `entries` keeps arrival order. */
export async function verify(env, entries) {
  const sig = entries.find(([k]) => k === 'Signature')?.[1];
  if (!sig || !env.MYPOS_PUBLIC_CERT) return false;
  const values = entries.filter(([k]) => k !== 'Signature').map(([, v]) => v).join('-');
  try {
    return await crypto.subtle.verify(ALG, await publicKey(env.MYPOS_PUBLIC_CERT), unb64(sig), enc.encode(base64Utf8(values)));
  } catch { return false; }
}

export function autoPostPage(action, params, title) {
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const inputs = params.map(([k, v]) => `<input type="hidden" name="${esc(k)}" value="${esc(v)}">`).join('');
  return `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${esc(title)}</title>
<style>body{font:16px system-ui;background:#0b1d2a;color:#efe7da;display:grid;place-items:center;height:100vh;margin:0}button{background:#c8a96a;border:0;padding:14px 28px;border-radius:999px;font-weight:600}</style>
<form id="f" method="post" action="${esc(action)}">${inputs}<p>Taking you to our secure myPOS payment page…</p><noscript><button>Continue to payment</button></noscript></form>
<script>document.getElementById('f').submit()</script>`;
}
