import { after } from "next/server";
import { z } from "zod";
import { onCancelled, onRescheduled } from "@/lib/automation";
import { formatSlot } from "@/lib/booking";
import { SlotUnavailable, getBooking, rescheduleBooking, setBookingStatus } from "@/lib/crm";
import { fail, json } from "@/lib/http-utils";
import { checkBookingToken } from "@/lib/tokens";

const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("cancel"), t: z.string() }),
  z.object({ action: z.literal("reschedule"), t: z.string(), startsAt: z.string().datetime() }),
]);

type Ctx = { params: Promise<{ id: string }> };

/** Customer self-service: cancel or move a booking with the link from their email. */
export async function PATCH(request: Request, { params }: Ctx) {
  const { id } = await params;
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return fail("Invalid request.");
  const booking = await getBooking(id);
  if (!booking || !checkBookingToken(id, parsed.data.t)) return fail("Booking not found.", 404);
  if (booking.status !== "confirmed") return fail("This booking can no longer be changed.", 409);
  if (Date.parse(booking.startsAt) < Date.now()) return fail("This appointment has already started.", 409);

  if (parsed.data.action === "cancel") {
    const b = (await setBookingStatus(id, "cancelled", "customer"))!;
    after(() => onCancelled(b));
    return json({ status: b.status });
  }
  try {
    const b = await rescheduleBooking(id, parsed.data.startsAt);
    after(() => onRescheduled(b));
    return json({ status: b.status, startsAt: b.startsAt, when: formatSlot(b.startsAt) });
  } catch (err) {
    if (err instanceof SlotUnavailable) return fail(err.message, 409);
    throw err;
  }
}
