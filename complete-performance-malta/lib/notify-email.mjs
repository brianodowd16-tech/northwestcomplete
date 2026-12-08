// Email via Resend (resend.com). Set RESEND_API_KEY, NOTIFY_EMAIL (the owner's
// address) and NOTIFY_FROM (a sender on your verified domain, e.g.
// "Complete Performance <concierge@completeperformance.mt>").
// Without them nothing is sent; myPOS still emails its own receipts.
export async function sendEmail({ to, subject, text }) {
  const { RESEND_API_KEY, NOTIFY_EMAIL, NOTIFY_FROM } = process.env;
  const recipients = to ? [to] : (NOTIFY_EMAIL || '').split(',').map(s => s.trim()).filter(Boolean);
  if (!RESEND_API_KEY || !NOTIFY_FROM || !recipients.length) return false;

  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { authorization: `Bearer ${RESEND_API_KEY}`, 'content-type': 'application/json' },
    body: JSON.stringify({ from: NOTIFY_FROM, to: recipients, subject, text }),
  });
  if (!res.ok) throw new Error(`Resend ${res.status}: ${await res.text()}`);
  return true;
}
