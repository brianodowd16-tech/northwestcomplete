import type { NextRequest } from "next/server";
import { MAX_DAYS_AHEAD, addDays, availability, getAppointmentType, localParts, zonedTime } from "@/lib/booking";
import { busyBetween } from "@/lib/crm";
import { FEATURES } from "@/lib/config";
import { dbConfigured } from "@/lib/db";
import { fail, json } from "@/lib/http-utils";

export async function GET(request: NextRequest) {
  if (!FEATURES.bookings || !dbConfigured()) return fail("Online booking isn't available.", 404);
  const sp = request.nextUrl.searchParams;
  const type = getAppointmentType(sp.get("type") ?? "");
  if (!type) return fail("Unknown appointment type.");
  const today = localParts(new Date()).date;
  const from = /^\d{4}-\d{2}-\d{2}$/.test(sp.get("from") ?? "") && sp.get("from")! >= today ? sp.get("from")! : today;
  const days = Math.min(Math.max(Number(sp.get("days")) || 14, 1), 31);
  if (from > addDays(today, MAX_DAYS_AHEAD)) return json({ type: type.id, days: [] });
  const busy = await busyBetween(zonedTime(from, "00:00"), zonedTime(addDays(from, days), "00:00"));
  return json({ type: type.id, days: availability(type, from, days, busy) });
}
