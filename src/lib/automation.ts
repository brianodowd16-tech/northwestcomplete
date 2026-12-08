import "server-only";
import { buildIcs, formatSlot, formatTime, getAppointmentType, googleCalendarUrl, type CalendarEvent } from "./booking";
import { SITE_URL, STORE } from "./config";
import {
  addEvent, completePastBookings, dueReminders, findLeadByEmail, getLead, markReminded, progressLead, upsertLead,
  type Booking, type Lead,
} from "./crm";
import { renderEmail, sendEmail, staffEmail, type Email } from "./email";
import { scoreLead } from "./pipeline";
import { bookingToken } from "./tokens";

/**
 * Everything that happens automatically after a customer acts: emails,
 * calendar invites, pipeline moves, staff alerts and CRM webhooks.
 * Failures are logged on the lead's timeline and never block the customer.
 */

const a = STORE.address;
const SHOWROOM = `${STORE.name}, ${a.street}, ${a.town}, ${a.county} ${a.eircode}`;

export const manageUrl = (b: Booking) => `${SITE_URL}/booking/${b.id}?t=${bookingToken(b.id)}`;
const adminUrl = (leadId: string) => `${SITE_URL}/admin?lead=${leadId}`;

export function calendarEvent(b: Booking, cancelled = false): CalendarEvent {
  const type = getAppointmentType(b.type);
  return {
    uid: b.id,
    startsAt: b.startsAt,
    endsAt: b.endsAt,
    title: `${type?.short ?? "Appointment"} · O'Dowd's Fireplaces & Stoves`,
    description: `${type?.name ?? "Appointment"} with O'Dowd's.\nManage or reschedule: ${manageUrl(b)}`,
    location: type?.location === "home" ? b.address || "Your home" : type?.location === "video" ? "Video call (link emailed before the call)" : SHOWROOM,
    url: manageUrl(b),
    cancelled,
  };
}

function whereText(b: Booking): string {
  const type = getAppointmentType(b.type);
  if (type?.location === "home") return b.address || "Your home";
  if (type?.location === "video") return "Video call: we'll email the link before the call";
  return `Our showroom, ${a.street}, ${a.town}`;
}

async function safely(leadId: string | null, label: string, fn: () => Promise<unknown>) {
  try {
    await fn();
  } catch (err) {
    console.error(`[automation] ${label} failed`, err);
    if (leadId) await addEvent(leadId, "automation.failed", `${label}: ${err instanceof Error ? err.message : String(err)}`).catch(() => {});
  }
}

async function send(leadId: string, label: string, email: Email) {
  await safely(leadId, label, async () => {
    const sent = await sendEmail(email);
    await addEvent(leadId, sent ? "email.sent" : "email.skipped", `${label} → ${email.to}`);
  });
}

/** Optional CRM/Zapier/Slack sync. Fire-and-forget with a short timeout. */
async function webhook(event: string, data: Record<string, unknown>) {
  const url = process.env.PIPELINE_WEBHOOK_URL || process.env.ENQUIRY_WEBHOOK_URL;
  if (!url) return;
  const lead = data.lead as Lead | undefined;
  await safely(lead?.id ?? null, `webhook ${event}`, async () => {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(process.env.ENQUIRY_WEBHOOK_SECRET ? { Authorization: `Bearer ${process.env.ENQUIRY_WEBHOOK_SECRET}` } : {}),
      },
      body: JSON.stringify({
        event,
        at: new Date().toISOString(),
        ...data,
        text: `${event}: ${lead?.name ?? ""} <${lead?.email ?? ""}>${lead ? ` · ${adminUrl(lead.id)}` : ""}`,
      }),
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) throw new Error(`webhook → ${res.status}`);
  });
}

/* ---------- enquiries ---------- */

export async function onEnquiry(lead: Lead, created: boolean, summary: string) {
  await Promise.all([
    send(lead.id, "enquiry acknowledgement", {
      to: lead.email,
      subject: "We've received your request · O'Dowd's",
      ...renderEmail(`Thank you, ${lead.name.split(" ")[0]}`, [
        { p: "Your request is with our team. A specialist will reply by email within one working day." },
        ...(summary ? [{ p: `Your details: ${summary}` }] : []),
        { p: "Prefer to pick a time yourself? You can book a showroom visit, home survey or video call online in under a minute." },
        { button: { label: "Book a time", href: `${SITE_URL}/book` } },
      ]),
    }),
    send(lead.id, "staff alert: enquiry", {
      to: staffEmail(),
      subject: `${lead.priority === "high" ? "🔥 " : ""}New enquiry: ${lead.name}${created ? "" : " (returning)"}`,
      replyTo: lead.email,
      ...renderEmail(`New enquiry from ${lead.name}`, [
        { rows: [["Email", lead.email], ["Phone", lead.phone || "–"], ["Town", lead.town || "–"], ["Priority", lead.priority], ["Source", lead.source]] },
        ...(summary ? [{ p: summary }] : []),
        ...(lead.message ? [{ p: `Message: ${lead.message}` }] : []),
        { button: { label: "Open in pipeline", href: adminUrl(lead.id) } },
      ]),
    }),
    webhook("lead.created", { lead }),
  ]);
}

/* ---------- bookings ---------- */

export async function onBooked(b: Booking) {
  const type = getAppointmentType(b.type)!;
  const when = formatSlot(b.startsAt);
  const ics = buildIcs(calendarEvent(b));
  const data = await getLead(b.leadId);
  await Promise.all([
    send(b.leadId, "booking confirmation", {
      to: b.email,
      subject: `Confirmed: ${type.short}, ${when}`,
      attachments: [{ filename: "odowds-appointment.ics", content: ics, contentType: "text/calendar; charset=utf-8; method=PUBLISH" }],
      ...renderEmail("You're booked in", [
        { p: `Thanks, ${b.name.split(" ")[0]}. Here are your details. The calendar invite is attached.` },
        { rows: [["Appointment", type.name], ["When", when], ["Duration", `${type.minutes} minutes`], ["Where", whereText(b)]] },
        { button: { label: "Reschedule or cancel", href: manageUrl(b) } },
        ...(type.id === "showroom" || type.id === "survey"
          ? [{ p: "To get the most from it, have your room measurements (length, width and ceiling height) and a few photos of the fireplace and chimney breast to hand." }]
          : []),
        { small: `Add to Google Calendar: ${googleCalendarUrl(calendarEvent(b))}` },
      ]),
    }),
    send(b.leadId, "staff alert: booking", {
      to: staffEmail(),
      subject: `New booking: ${type.short}, ${when} · ${b.name}`,
      replyTo: b.email,
      attachments: [{ filename: "booking.ics", content: ics, contentType: "text/calendar; charset=utf-8; method=PUBLISH" }],
      ...renderEmail(`${type.name} booked`, [
        { rows: [["Customer", b.name], ["Email", b.email], ["Phone", b.phone || "–"], ["When", when], ["Where", whereText(b)], ["Notes", b.notes || "–"]] },
        ...(data?.lead.consultation ? [{ p: `Consultation: ${data.lead.consultation}` }] : []),
        { button: { label: "Open in pipeline", href: adminUrl(b.leadId) } },
      ]),
    }),
    webhook("booking.created", { booking: b, lead: data?.lead }),
  ]);
}

export async function onRescheduled(b: Booking) {
  const type = getAppointmentType(b.type)!;
  const when = formatSlot(b.startsAt);
  await Promise.all([
    send(b.leadId, "reschedule confirmation", {
      to: b.email,
      subject: `Rescheduled: ${type.short}, ${when}`,
      attachments: [{ filename: "odowds-appointment.ics", content: buildIcs(calendarEvent(b)), contentType: "text/calendar; charset=utf-8; method=PUBLISH" }],
      ...renderEmail("Your new time is confirmed", [
        { rows: [["Appointment", type.name], ["When", when], ["Where", whereText(b)]] },
        { button: { label: "Manage booking", href: manageUrl(b) } },
      ]),
    }),
    send(b.leadId, "staff alert: reschedule", {
      to: staffEmail(),
      subject: `Rescheduled: ${b.name} → ${when}`,
      ...renderEmail(`${b.name} moved their ${type.short.toLowerCase()}`, [{ rows: [["New time", when], ["Email", b.email]] }, { button: { label: "Open in pipeline", href: adminUrl(b.leadId) } }]),
    }),
    webhook("booking.rescheduled", { booking: b }),
  ]);
}

export async function onCancelled(b: Booking, byStaff = false) {
  const type = getAppointmentType(b.type)!;
  const when = formatSlot(b.startsAt);
  await Promise.all([
    send(b.leadId, "cancellation", {
      to: b.email,
      subject: `Cancelled: ${type.short}, ${when}`,
      attachments: [{ filename: "odowds-appointment.ics", content: buildIcs(calendarEvent(b, true)), contentType: "text/calendar; charset=utf-8; method=CANCEL" }],
      ...renderEmail("Your appointment is cancelled", [
        { p: `Your ${type.name.toLowerCase()} on ${when} has been cancelled.` },
        { p: "Whenever you're ready, you can book a new time online." },
        { button: { label: "Book a new time", href: `${SITE_URL}/book?type=${type.id}` } },
      ]),
    }),
    ...(byStaff
      ? []
      : [
          send(b.leadId, "staff alert: cancellation", {
            to: staffEmail(),
            subject: `Cancelled: ${b.name}, ${when}`,
            ...renderEmail(`${b.name} cancelled`, [{ rows: [["Was", when], ["Appointment", type.name]] }, { button: { label: "Open in pipeline", href: adminUrl(b.leadId) } }]),
          }),
        ]),
    webhook("booking.cancelled", { booking: b }),
  ]);
}

/* ---------- scheduled jobs ---------- */

export async function runScheduledJobs(now = new Date()) {
  const reminders = await dueReminders(now);
  for (const b of reminders) {
    const type = getAppointmentType(b.type)!;
    await send(b.leadId, "reminder", {
      to: b.email,
      subject: `Reminder: ${type.short} on ${formatSlot(b.startsAt, { weekday: "long" })} at ${formatTime(b.startsAt)}`,
      ...renderEmail("See you soon", [
        { p: `A quick reminder of your ${type.name.toLowerCase()}.` },
        { rows: [["When", formatSlot(b.startsAt)], ["Where", whereText(b)]] },
        { button: { label: "Need to change it?", href: manageUrl(b) } },
      ]),
    });
    await markReminded(b.id);
  }

  const completed = await completePastBookings(now);
  for (const b of completed) {
    await send(b.leadId, "follow-up", {
      to: b.email,
      subject: "Thank you for visiting O'Dowd's",
      ...renderEmail(`Thanks for your time, ${b.name.split(" ")[0]}`, [
        { p: "We hope it was helpful. Your specialist will follow up with your recommendation and quotation." },
        { p: "Questions in the meantime? Just reply to this email." },
        { button: { label: "Browse current offers", href: `${SITE_URL}/shop` } },
      ]),
    });
  }
  return { reminders: reminders.length, completed: completed.length };
}

/* ---------- payments ---------- */

/** A paid online order: create or update the customer and mark them won. */
export async function onOrderPaid(order: { id: number; number: string; total: string; billing: { first_name: string; last_name: string; email?: string; phone?: string } }) {
  const email = order.billing.email;
  if (!email) return;
  await safely(null, "order → pipeline", async () => {
    const existing = await findLeadByEmail(email);
    const { lead } = existing
      ? { lead: existing }
      : await upsertLead({ name: `${order.billing.first_name} ${order.billing.last_name}`.trim(), email, phone: order.billing.phone, source: "online order" });
    const cents = Math.round(Number(order.total) * 100);
    await addEvent(lead.id, "order.paid", `Order #${order.number}, €${order.total}`);
    await progressLead(lead.id, "won", `order #${order.number}`, { valueCents: cents, score: scoreLead({ paidCents: cents }) });
    await webhook("order.paid", { lead, order: { id: order.id, number: order.number, total: order.total } });
  });
}
