// Optional instant email to the owner when a payment is confirmed, via Resend (resend.com).
// Set RESEND_API_KEY, NOTIFY_EMAIL (where to send) and NOTIFY_FROM (a sender on your
// verified domain, e.g. "TAR Performance <bookings@tarperformance.ie>").
// Without them this does nothing – myPOS still emails its own payment receipts.
export async function sendOwnerEmail({ subject, text }) {
  const { RESEND_API_KEY, NOTIFY_EMAIL, NOTIFY_FROM } = process.env;
  if (!RESEND_API_KEY || !NOTIFY_EMAIL || !NOTIFY_FROM) return false;

  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { authorization: `Bearer ${RESEND_API_KEY}`, 'content-type': 'application/json' },
    body: JSON.stringify({ from: NOTIFY_FROM, to: NOTIFY_EMAIL.split(',').map(s => s.trim()), subject, text }),
  });
  if (!res.ok) throw new Error(`Resend ${res.status}: ${await res.text()}`);
  return true;
}
