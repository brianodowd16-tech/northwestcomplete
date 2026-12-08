import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { BookingFlow } from "@/components/BookingFlow";
import { FEATURES, STORE } from "@/lib/config";
import { dbConfigured } from "@/lib/db";

export const metadata: Metadata = {
  title: "Book a Visit",
  description: "Book a showroom consultation, home survey, video call or servicing drop-off with O'Dowd's in Carrick-on-Shannon. Instant confirmation.",
};

type Props = { searchParams: Promise<{ type?: string }> };

export default async function BookPage({ searchParams }: Props) {
  if (!FEATURES.bookings) notFound();
  const { type } = await searchParams;
  const a = STORE.address;
  return (
    <div className="wrap book">
      <header className="book__head">
        <h1>Book a visit</h1>
        <p className="lead">Instant confirmation. Reschedule any time.</p>
      </header>
      <div className="panel">
        {dbConfigured() ? (
          <BookingFlow initialType={type} />
        ) : (
          <p className="alert alert--info">Online booking is being set up. Please <Link className="link" href="/#consultation">start a consultation</Link> or email {STORE.email}.</p>
        )}
      </div>
      <p className="book__foot muted">{a.street}, {a.town}, {a.county} {a.eircode} · <a className="link" href={STORE.mapUrl} target="_blank" rel="noopener">Directions</a></p>
    </div>
  );
}
