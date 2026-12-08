// myPOS Checkout API (v1.4) — IPCPurchase requests and IPCPurchaseNotify checks.
//
// Signing, per myPOS: join every POST value (in the order sent, Signature
// excluded) with "-", base64 the result, sign that text with the store's RSA
// private key (SHA-256), base64 the signature, and send it as the LAST field.
// Notifications from myPOS are verified the same way with myPOS's public
// certificate. https://developers.mypos.com/en/doc/online_payments/v1_4/336-authentication

import { createSign, createVerify } from 'node:crypto';

export const ENDPOINTS = {
  test: 'https://www.mypos.com/vmp/checkout-test',
  live: 'https://www.mypos.com/vmp/checkout',
};

const money = (n) => (Math.round(n * 100) / 100).toFixed(2);

function signable(fields) {
  return Buffer.from(fields.map(([, v]) => String(v)).join('-'), 'utf8').toString('base64');
}

export function sign(fields, privateKeyPem) {
  const s = createSign('RSA-SHA256');
  s.update(signable(fields));
  return s.sign(privateKeyPem, 'base64');
}

// `fields` are [name, value] pairs in the order myPOS sent them, Signature included.
export function verify(fields, publicCertPem) {
  const sig = fields.find(([k]) => k === 'Signature')?.[1];
  if (!sig) return false;
  const v = createVerify('RSA-SHA256');
  v.update(signable(fields.filter(([k]) => k !== 'Signature')));
  try {
    return v.verify(publicCertPem, sig, 'base64');
  } catch {
    return false;
  }
}

// Builds the ordered, signed IPCPurchase form. `lines` are priced on the
// server (never trust prices from the browser): [{ name, qty, price }].
export function purchaseForm({ config, orderId, lines, customer, urls, note }) {
  const currency = config.currency;
  const total = lines.reduce((sum, l) => sum + l.qty * l.price, 0);
  const fields = [
    ['IPCmethod', 'IPCPurchase'],
    ['IPCVersion', '1.4'],
    ['IPCLanguage', config.language ?? 'EN'],
    ['SID', config.sid],
    ['WalletNumber', config.walletNumber],
    ['Amount', money(total)],
    ['Currency', currency],
    ['OrderID', orderId],
    ['URL_OK', urls.ok],
    ['URL_Cancel', urls.cancel],
    ['URL_Notify', urls.notify],
    ['CardTokenRequest', '0'],
    ['KeyIndex', String(config.keyIndex)],
    ['PaymentParametersRequired', '1'],
    ['CustomerEmail', customer.email],
    ['CustomerFirstNames', customer.firstName],
    ['CustomerFamilyName', customer.lastName],
    ['CustomerPhone', customer.phone ?? ''],
    ['CustomerCountry', customer.country ?? 'MLT'],
    ['CustomerCity', customer.city ?? ''],
    ['CustomerZIPCode', customer.zip ?? ''],
    ['CustomerAddress', customer.address ?? ''],
    ['Note', note ?? ''],
    ['CartItems', String(lines.length)],
  ];
  lines.forEach((l, i) => {
    const n = i + 1;
    fields.push(
      [`Article_${n}`, l.name.slice(0, 120)],
      [`Quantity_${n}`, String(l.qty)],
      [`Price_${n}`, money(l.price)],
      [`Amount_${n}`, money(l.qty * l.price)],
      [`Currency_${n}`, currency],
    );
  });
  fields.push(['Signature', sign(fields, config.privateKey)]);
  return { action: config.test ? ENDPOINTS.test : ENDPOINTS.live, fields, total: money(total) };
}
