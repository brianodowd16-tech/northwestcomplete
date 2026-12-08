import { after } from "next/server";
import { z } from "zod";
import { onBooked } from "@/lib/automation";
import { formatSlot, getAppointmentType, googleCalendarUrl } from "@/lib/booking";
import { SlotUnavailable, createBooking, upsertLead } from "@/lib/crm";
import { FEATURES } from "@/lib/config";
import { dbConfigured } from "@/lib/db";
import { fail, json } from "@/lib/http-utils";
import { clientKey, rateLimit } from "@/lib/ratelimit";
import { calendarEvent, manageUrl } from "@/lib/automation";

const Body = z.object({
  type: z.string(),
  startsAt: z.string().datetime(),
  name: z.string().trim().min(2).max(80),
  email: z.string().trim().email().max(120),
  phone: z.string().trim().max(30).default(""),
  address: z.string().trim().max(200).default(""),
  notes: z.string().trim().max(1000).default(""),
  consultation: z.string().max(2000).default(""),
  project: z.string().max(40).default(""),
  priority: z.enum(["high", "normal", "low"]).default("normal"),
  source: z.string().max(40).default("booking"),
  company: z.string().max(0).optional().or(z.literal("")),
});

export async function POST(request: Request) {
  if (!FEATURES.bookings || !dbConfigured()) return fail("Online booking isn't available.", 404);
  if (!rateLimit(`booking:${clientKey(request)}`, 8, 60 * 60_000)) return fail("Too many booking attempts. Please try again later.", 429);
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return fail("Please add your name and a valid email address.");
  const b = parsed.data;
  if (b.company) return json({ ok: true });
  const type = getAppointmentType(b.type);
  if (!type) return fail("Please choose an appointment type.");
  if (type.needsAddress && b.address.length < 5) return fail("Please add the address for the home survey.");

  const { lead } = await upsertLead({
    name: b.name,
    email: b.email,
    phone: b.phone,
    town: type.needsAddress ? b.address : "",
    source: b.source,
    priority: b.priority,
    project: b.project,
    consultation: b.consultation,
    message: b.notes,
  });
  try {
    const booking = await createBooking(lead.id, b);
    after(() => onBooked(booking));
    return json({
      booking: { id: booking.id, type: type.id, startsAt: booking.startsAt, endsAt: booking.endsAt, when: formatSlot(booking.startsAt) },
      manageUrl: manageUrl(booking),
      googleUrl: googleCalendarUrl(calendarEvent(booking)),
    });
  } catch (err) {
    if (err instanceof SlotUnavailable) return fail(err.message, 409);
    throw err;
  }
}
