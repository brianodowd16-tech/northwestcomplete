import type { NextRequest } from "next/server";
import { calendarEvent } from "@/lib/automation";
import { buildIcs } from "@/lib/booking";
import { getBooking } from "@/lib/crm";
import { checkBookingToken } from "@/lib/tokens";

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const t = request.nextUrl.searchParams.get("t") ?? "";
  const b = await getBooking(id);
  if (!b || !checkBookingToken(id, t)) return new Response("Not found", { status: 404 });
  return new Response(buildIcs(calendarEvent(b, b.status === "cancelled")), {
    headers: { "Content-Type": "text/calendar; charset=utf-8", "Content-Disposition": 'attachment; filename="odowds-appointment.ics"' },
  });
}
