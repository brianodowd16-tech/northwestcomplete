// myPOS Checkout (IPC v1.4) helpers: config, request signing, notification verification.
//
// Signature scheme (myPOS docs + official PHP SDK, verified against the sandbox):
//   values only, in the order they are posted, joined with "-",
//   base64-encoded, then RSA PKCS#1 v1.5 / SHA-256 signed, then base64.
import crypto from 'node:crypto';

export const ENDPOINTS = {
  test: 'https://www.mypos.com/vmp/checkout-test',
  live: 'https://www.mypos.com/vmp/checkout',
};

// Public myPOS sandbox credentials, from
// https://developers.mypos.com/online-payments/initial-setup-and-testing/testing-in-sandbox/test-data
// Used only in test mode when no credentials are configured. Never usable in live mode.
const SANDBOX = {
  sid: '000000000000010',
  wallet: '61938166610',
  keyIndex: '1',
  privateKey: `-----BEGIN RSA PRIVATE KEY-----
MIICXAIBAAKBgQCf0TdcTuphb7X+Zwekt1XKEWZDczSGecfo6vQfqvraf5VPzcnJ
2Mc5J72HBm0u98EJHan+nle2WOZMVGItTa/2k1FRWwbt7iQ5dzDh5PEeZASg2UWe
hoR8L8MpNBqH6h7ZITwVTfRS4LsBvlEfT7Pzhm5YJKfM+CdzDM+L9WVEGwIDAQAB
AoGAYfKxwUtEbq8ulVrD3nnWhF+hk1k6KejdUq0dLYN29w8WjbCMKb9IaokmqWiQ
5iZGErYxh7G4BDP8AW/+M9HXM4oqm5SEkaxhbTlgks+E1s9dTpdFQvL76TvodqSy
l2E2BghVgLLgkdhRn9buaFzYta95JKfgyKGonNxsQA39PwECQQDKbG0Kp6KEkNgB
srCq3Cx2od5OfiPDG8g3RYZKx/O9dMy5CM160DwusVJpuywbpRhcWr3gkz0QgRMd
IRVwyxNbAkEAyh3sipmcgN7SD8xBG/MtBYPqWP1vxhSVYPfJzuPU3gS5MRJzQHBz
sVCLhTBY7hHSoqiqlqWYasi81JzBEwEuQQJBAKw9qGcZjyMH8JU5TDSGllr3jybx
FFMPj8TgJs346AB8ozqLL/ThvWPpxHttJbH8QAdNuyWdg6dIfVAa95h7Y+MCQEZg
jRDl1Bz7eWGO2c0Fq9OTz3IVLWpnmGwfW+HyaxizxFhV+FOj1GUVir9hylV7V0DU
QjIajyv/oeDWhFQ9wQECQCydhJ6NaNQOCZh+6QTrH3TC5MeBA1Yeipoe7+BhsLNr
cFG8s9sTxRnltcZl1dXaBSemvpNvBizn0Kzi8G3ZAgc=
-----END RSA PRIVATE KEY-----`,
  publicCert: `-----BEGIN CERTIFICATE-----
MIIBsTCCARoCCQCCPjNttGNQWDANBgkqhkiG9w0BAQsFADAdMQswCQYDVQQGEwJC
RzEOMAwGA1UECgwFbXlQT1MwHhcNMTgxMDEyMDcwOTEzWhcNMjgxMDA5MDcwOTEz
WjAdMQswCQYDVQQGEwJCRzEOMAwGA1UECgwFbXlQT1MwgZ8wDQYJKoZIhvcNAQEB
BQADgY0AMIGJAoGBAML+VTmiY4yChoOTMZTXAIG/mk+xf/9mjwHxWzxtBJbNncNK
0OLI0VXYKW2GgVklGHHQjvew1hTFkEGjnCJ7f5CDnbgxevtyASDGst92a6xcAedE
adP0nFXhUz+cYYIgIcgfDcX3ZWeNEF5kscqy52kpD2O7nFNCV+85vS4duJBNAgMB
AAEwDQYJKoZIhvcNAQELBQADgYEACj0xb+tNYERJkL+p+zDcBsBK4RvknPlpk+YP
ephunG2dBGOmg/WKgoD1PLWD2bEfGgJxYBIg9r1wLYpDC1txhxV+2OBQS86KULh0
NEcr0qEY05mI4FlE+D/BpT/+WFyKkZug92rK0Flz71Xy/9mBXbQfm+YK6l9roRYd
J4sHeQc=
-----END CERTIFICATE-----`,
};

// PEMs pasted into a dashboard often lose their newlines; accept "\n" escapes too.
const pem = v => (v || '').replace(/\r/g, '').replace(/\\r/g, '').replace(/\\n/g, '\n').trim();

/**
 * Reads the myPOS settings from environment variables.
 *   MYPOS_MODE         'test' (default) or 'live'
 *   MYPOS_CONFIG_PACK  the base64 "configuration pack" from the myPOS store settings, or:
 *   MYPOS_SID, MYPOS_WALLET, MYPOS_KEY_INDEX, MYPOS_PRIVATE_KEY, MYPOS_PUBLIC_CERT
 *   MYPOS_PAYMENT_METHOD  optional, e.g. '1' = cards only (default), '3' = all methods
 */
export function loadConfig(env = process.env) {
  const mode = env.MYPOS_MODE === 'live' ? 'live' : 'test';
  let cfg = {
    sid: env.MYPOS_SID,
    wallet: env.MYPOS_WALLET,
    keyIndex: env.MYPOS_KEY_INDEX,
    privateKey: pem(env.MYPOS_PRIVATE_KEY),
    publicCert: pem(env.MYPOS_PUBLIC_CERT),
  };

  if (env.MYPOS_CONFIG_PACK) {
    const pack = JSON.parse(Buffer.from(env.MYPOS_CONFIG_PACK.trim(), 'base64').toString('utf8'));
    cfg = { sid: pack.sid, wallet: pack.cn, keyIndex: String(pack.idx), privateKey: pem(pack.pk), publicCert: pem(pack.pc) };
  }

  const complete = cfg.sid && cfg.wallet && cfg.keyIndex && cfg.privateKey && cfg.publicCert;
  if (!complete) {
    if (mode === 'live') throw new Error('myPOS live mode needs MYPOS_CONFIG_PACK or all MYPOS_* credentials');
    cfg = { ...SANDBOX };
  }
  if (mode === 'live' && cfg.sid === SANDBOX.sid) {
    throw new Error('myPOS live mode is configured with the public sandbox credentials');
  }

  return {
    ...cfg,
    keyIndex: String(cfg.keyIndex),
    mode,
    url: ENDPOINTS[mode],
    paymentMethod: env.MYPOS_PAYMENT_METHOD ?? '1',
  };
}

const signInput = values => Buffer.from(Buffer.from(values.join('-'), 'utf8').toString('base64'));

export function sign(values, privateKey) {
  return crypto.sign('sha256', signInput(values), privateKey).toString('base64');
}

export function verify(values, signature, publicKeyOrCert) {
  try {
    const key = crypto.createPublicKey(publicKeyOrCert);
    return crypto.verify('sha256', signInput(values), key, Buffer.from(signature, 'base64'));
  } catch {
    return false;
  }
}

export const money = n => (Math.round(n * 100) / 100).toFixed(2);

// Strip control characters and trim to a safe length for myPOS text fields.
export const clean = (v, max = 100) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

/**
 * Builds the signed IPCPurchase form fields as ordered [name, value] pairs.
 * Order matters: the signature covers the values in exactly this order.
 * No customer details are sent: the customer enters them on the myPOS page
 * (PaymentParametersRequired = 2), so the site never collects personal data.
 */
export function buildPurchase(cfg, { orderId, amount, currency, item, note, urls, storeCard = false }) {
  const total = money(amount);
  const fields = [
    ['IPCmethod', 'IPCPurchase'],
    ['IPCVersion', '1.4'],
    ['IPCLanguage', 'EN'],
    ['SID', cfg.sid],
    ['WalletNumber', cfg.wallet],
    ['Amount', total],
    ['Currency', currency],
    ['OrderID', orderId],
    ['URL_OK', urls.ok],
    ['URL_Cancel', urls.cancel],
    ['URL_Notify', urls.notify],
    // 2 = pay and store the card; myPOS returns a CardToken for later monthly charges.
    ['CardTokenRequest', storeCard ? '2' : '0'],
    ['KeyIndex', cfg.keyIndex],
    ['PaymentParametersRequired', '2'],
    ...(cfg.paymentMethod ? [['PaymentMethod', String(cfg.paymentMethod)]] : []),
    ['Note', clean(note, 200)],
    ['CartItems', '1'],
    ['Article_1', clean(item, 100)],
    ['Quantity_1', '1'],
    ['Price_1', total],
    ['Amount_1', total],
    ['Currency_1', currency],
  ];
  fields.push(['Signature', sign(fields.map(f => f[1]), cfg.privateKey)]);
  return fields;
}

/**
 * Verifies a callback from myPOS (IPCPurchaseNotify, IPCPurchaseOK, ...).
 * `pairs` are the posted [name, value] pairs in the order received.
 */
export function verifyCallback(pairs, publicCert) {
  const sigPair = pairs.find(([k]) => k.toLowerCase() === 'signature');
  if (!sigPair) return false;
  const values = pairs.filter(([k]) => k.toLowerCase() !== 'signature').map(([, v]) => v);
  return verify(values, sigPair[1], publicCert);
}

/** Order reference: <PREFIX>-<PART>-...-<random>, e.g. CP-FULL-VALET-20261212-8F2A11C0. */
export function newOrderId(prefix, ...parts) {
  const rand = crypto.randomBytes(4).toString('hex').toUpperCase();
  return [prefix, ...parts.map(p => String(p).toUpperCase()), rand].join('-').slice(0, 80);
}

/**
 * Charges a stored card (IPCIAPurchase with CardToken), server to server.
 * Used for monthly membership renewals. Returns { ok, trnref, status, message }.
 * Note: myPOS enables token charges on a production store after reviewing the integration.
 */
export function buildTokenCharge(cfg, { orderId, amount, currency, cardToken, item, note }) {
  const total = money(amount);
  const fields = [
    ['IPCmethod', 'IPCIAPurchase'],
    ['IPCVersion', '1.4'],
    ['IPCLanguage', 'EN'],
    ['SID', cfg.sid],
    ['WalletNumber', cfg.wallet],
    ['KeyIndex', cfg.keyIndex],
    ['OrderID', orderId],
    ['Amount', total],
    ['Currency', currency],
    ['CardToken', cardToken],
    ['Note', clean(note, 200)],
    ['CartItems', '1'],
    ['Article_1', clean(item, 100)],
    ['Quantity_1', '1'],
    ['Price_1', total],
    ['Amount_1', total],
    ['Currency_1', currency],
    ['OutputFormat', 'JSON'],
  ];
  fields.push(['Signature', sign(fields.map(f => f[1]), cfg.privateKey)]);
  return fields;
}

// myPOS signs responses over every value in order; nested values are flattened.
const flatValues = v => (v && typeof v === 'object' ? Object.values(v).flatMap(flatValues) : [String(v)]);

export function verifyJsonResponse(data, publicCert) {
  const entries = Object.entries(data || {});
  const sig = entries.find(([k]) => k.toLowerCase() === 'signature');
  if (!sig) return false;
  const values = entries.filter(([k]) => k.toLowerCase() !== 'signature').flatMap(([, v]) => flatValues(v));
  return verify(values, sig[1], publicCert);
}

export async function chargeToken(cfg, charge, fetchImpl = fetch) {
  const res = await fetchImpl(cfg.url, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(buildTokenCharge(cfg, charge)),
  });
  const raw = await res.text();
  let data;
  try {
    data = JSON.parse(raw);
    data = data.IPCmethod || data.Status !== undefined ? data : Object.values(data)[0];
  } catch {
    return { ok: false, status: 'bad-response', message: raw.slice(0, 200) };
  }
  if (!verifyJsonResponse(data, cfg.publicCert)) return { ok: false, status: 'bad-signature', message: 'Response signature invalid' };
  const ok = String(data.Status) === '0';
  return { ok, trnref: data.IPC_Trnref || '', status: String(data.Status), message: data.StatusMsg || '' };
}
