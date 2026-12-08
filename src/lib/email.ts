import "server-only";
import { STORE } from "./config";

/**
 * Transactional email via Resend (resend.com). Set RESEND_API_KEY and a
 * verified sender in EMAIL_FROM. Without a key, emails are logged instead so
 * bookings still work end to end in development.
 */

export type Attachment = { filename: string; content: string; contentType: string };
export type Email = { to: string; subject: string; html: string; text: string; replyTo?: string; attachments?: Attachment[] };

export const emailConfigured = () => Boolean(process.env.RESEND_API_KEY);
export const staffEmail = () => process.env.STAFF_EMAIL || STORE.email;

export async function sendEmail(e: Email): Promise<boolean> {
  if (!process.env.RESEND_API_KEY) {
    console.info(`[email:not-sent] to=${e.to} subject="${e.subject}"`);
    return false;
  }
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: process.env.EMAIL_FROM || `O'Dowd's Fireplaces & Stoves <bookings@odowdscarrick.com>`,
      to: [e.to],
      subject: e.subject,
      html: e.html,
      text: e.text,
      reply_to: e.replyTo || STORE.email,
      attachments: e.attachments?.map((a) => ({ filename: a.filename, content: Buffer.from(a.content).toString("base64"), content_type: a.contentType })),
    }),
  });
  if (!res.ok) throw new Error(`Resend ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return true;
}

/* ---------- template ---------- */

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export type Block = { p: string } | { rows: [string, string][] } | { button: { label: string; href: string } } | { small: string };

/** Builds matching HTML and plain-text bodies from simple blocks. */
export function renderEmail(heading: string, blocks: Block[]): { html: string; text: string } {
  const a = STORE.address;
  const html = `<!doctype html><html><body style="margin:0;background:#f5f3ef;font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;color:#161513">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f5f3ef;padding:32px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border:1px solid #e2ddd5;border-radius:10px">
<tr><td style="background:#121110;padding:22px 28px;border-radius:10px 10px 0 0;color:#ece6dd;font-size:13px;letter-spacing:.14em;text-transform:uppercase">O'Dowd's Fireplaces &amp; Stoves</td></tr>
<tr><td style="padding:28px">
<h1 style="font-size:22px;line-height:1.25;margin:0 0 16px">${esc(heading)}</h1>
${blocks
  .map((b) =>
    "p" in b
      ? `<p style="font-size:15px;line-height:1.6;margin:0 0 14px;color:#3b3834">${esc(b.p)}</p>`
      : "rows" in b
        ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:6px 0 18px;border-top:1px solid #e2ddd5">${b.rows
            .map(([k, v]) => `<tr><td style="padding:10px 0;border-bottom:1px solid #e2ddd5;color:#746e67;font-size:13px;width:38%">${esc(k)}</td><td style="padding:10px 0;border-bottom:1px solid #e2ddd5;font-size:14px;font-weight:600">${esc(v)}</td></tr>`)
            .join("")}</table>`
        : "button" in b
          ? `<p style="margin:20px 0"><a href="${esc(b.button.href)}" style="display:inline-block;background:#c0531e;color:#ffffff;text-decoration:none;font-weight:600;padding:13px 22px;border-radius:4px">${esc(b.button.label)}</a></p>`
          : `<p style="font-size:12px;line-height:1.5;margin:0 0 10px;color:#746e67">${esc(b.small)}</p>`,
  )
  .join("\n")}
</td></tr>
<tr><td style="padding:18px 28px;border-top:1px solid #e2ddd5;font-size:12px;color:#746e67">${esc(`${STORE.name} · ${a.street}, ${a.town}, ${a.county} ${a.eircode} · ${STORE.email}`)}</td></tr>
</table></td></tr></table></body></html>`;

  const text = [
    heading,
    "",
    ...blocks.map((b) =>
      "p" in b ? b.p : "rows" in b ? b.rows.map(([k, v]) => `${k}: ${v}`).join("\n") : "button" in b ? `${b.button.label}: ${b.button.href}` : b.small,
    ),
    "",
    `${STORE.name}, ${a.street}, ${a.town}, ${a.county} ${a.eircode}`,
  ].join("\n\n");

  return { html, text };
}
