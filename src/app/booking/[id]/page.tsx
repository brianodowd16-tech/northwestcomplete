import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ManageBooking } from "@/components/ManageBooking";
import { calendarEvent } from "@/lib/automation";
import { getAppointmentType, googleCalendarUrl } from "@/lib/booking";
import { FEATURES, STORE } from "@/lib/config";
import { getBooking } from "@/lib/crm";
import { checkBookingToken } from "@/lib/tokens";

export const metadata: Metadata = { title: "Your booking", robots: { index: false } };
export const dynamic = "force-dynamic";

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ t?: string }> };

export default async function BookingPage({ params, searchParams }: Props) {
  if (!FEATURES.bookings) notFound();
  const { id } = await params;
  const { t = "" } = await searchParams;
  const b = await getBooking(id);
  if (!b || !checkBookingToken(id, t)) notFound();
  const type = getAppointmentType(b.type)!;
  const a = STORE.address;
  const where = type.location === "home" ? b.address : type.location === "video" ? "Video call (we'll email the link)" : `${a.street}, ${a.town}, ${a.county} ${a.eircode}`;
  return (
    <div className="wrap" style={{ maxWidth: 820, paddingBottom: 96 }}>
      <header className="page-head">
        <p className="eyebrow">Your booking</p>
        <h1>Hello, {b.name.split(" ")[0]}</h1>
        <p className="lead">Everything about your appointment, in one place. Changes are confirmed by email straight away.</p>
      </header>
      <ManageBooking id={b.id} token={t} type={b.type} startsAt={b.startsAt} status={b.status} where={where} googleUrl={googleCalendarUrl(calendarEvent(b))} />
    </div>
  );
}
