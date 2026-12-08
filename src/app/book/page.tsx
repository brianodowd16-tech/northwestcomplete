import type { Metadata } from "next";
import { BookingFlow } from "@/components/BookingFlow";
import { Icon } from "@/components/Icon";
import { STORE } from "@/lib/config";
import { dbConfigured } from "@/lib/db";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Book a Visit",
  description: "Book a showroom consultation, home survey, video call or servicing drop-off with O'Dowd's in Carrick-on-Shannon. Instant confirmation.",
};

type Props = { searchParams: Promise<{ type?: string }> };

export default async function BookPage({ searchParams }: Props) {
  const { type } = await searchParams;
  const a = STORE.address;
  return (
    <div className="wrap">
      <header className="page-head">
        <p className="eyebrow">Book online</p>
        <h1>Book a visit in <span className="accent">under a minute</span></h1>
        <p className="lead">Choose a time that suits you. You&apos;ll get an instant confirmation and a calendar invite, and you can reschedule any time.</p>
      </header>
      <div className="book-layout">
        <div className="panel">
          {dbConfigured() ? (
            <BookingFlow initialType={type} />
          ) : (
            <p className="alert alert--info">Online booking is being set up. Please <Link className="link" href="/#consultation">start a consultation</Link> or email {STORE.email} and we&apos;ll arrange a time.</p>
          )}
        </div>
        <aside className="book-aside">
          <h2>What to expect</h2>
          <ul className="ticks">
            <li>A specialist who knows stoves, flues and fireplaces inside out</li>
            <li>Honest advice on output, fuel and running costs for your home</li>
            <li>A written recommendation and quotation after your visit</li>
          </ul>
          <dl className="dl">
            <div><dt>Showroom</dt><dd>{a.street}, {a.town}, {a.county} {a.eircode}</dd></div>
            <div><dt>Bring along</dt><dd>Room measurements and a few photos of the fireplace or chimney breast</dd></div>
          </dl>
          <p style={{ marginTop: 24 }}><a className="arrow-link" href={STORE.mapUrl} target="_blank" rel="noopener">Get directions <Icon name="arrow" size={16} /></a></p>
        </aside>
      </div>
    </div>
  );
}
