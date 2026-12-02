import { EVENT_KINDS, type EventKind } from "@round/core";
import { whatsOn } from "@round/db/events";
import Link from "next/link";
import { eur } from "@/components/format";
import { myTickets, ticketsAvailable } from "@round/db/tickets";
import { TicketBuy } from "@/components/TicketBuy";
import { currentGuest, loadVenue } from "@/lib/server";

export const dynamic = "force-dynamic";

export default async function WhatsOn({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ k?: string }> }) {
  const venue = await loadVenue((await params).slug);
  const k = (await searchParams).k;
  const kind = k && k in EVENT_KINDS ? (k as EventKind) : null;
  const tz = venue.timezone;
  const all = await whatsOn(venue, new Date(), new Date(Date.now() + 42 * 86_400_000));
  const list = kind ? all.filter((o) => o.kind === kind) : all;
  const dayKey = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: tz });
  const today = dayKey(new Date()), tomorrow = dayKey(new Date(Date.now() + 86_400_000));
  const days = [...new Set(list.map((o) => dayKey(o.start)))];
  const time = (d: Date) => d.toLocaleTimeString("en-IE", { timeZone: tz, hour: "2-digit", minute: "2-digit" });
  const kinds = [...new Set(all.map((o) => o.kind))];
  const guest = await currentGuest();
  const mine = guest ? (await myTickets(venue, guest.id)).filter((x) => x.ticket.status === "paid") : [];
  type Tk = { ticketCapacity?: number | null };
  const ticketed = list.filter((o) => !o.auto && (o as Tk).ticketCapacity && o.coverCents).slice(0, 20);
  const left = new Map(await Promise.all(ticketed.map(async (o) => [o.key, await ticketsAvailable(venue, o.id, o.start)] as const)));
  return (
    <div className="stack">
      <div className="row wrap">
        <h1 style={{ fontSize: 26 }}>What&apos;s on</h1>
        <a className="btn sm ghost" href={`/v/${venue.slug}/events.ics`}>📅 Add all to my calendar</a>
      </div>
      {mine.length > 0 && (
        <section className="panel stack">
          <h3>Your tickets</h3>
          {mine.map(({ ticket, title }) => (
            <div key={ticket.id} className="row">
              <span><b>{title}</b><div className="muted small">{ticket.occursAt.toLocaleString("en-IE", { timeZone: tz, weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })} · {ticket.qty} {ticket.qty > 1 ? "tickets" : "ticket"}</div></span>
              <b className="num" style={{ fontSize: 20, letterSpacing: 2 }}>{ticket.code}</b>
            </div>
          ))}
          <span className="muted small">Show the code at the door. Refunds: ask the venue before the event starts.</span>
        </section>
      )}
      {venue.fplCode && (
        <a className="card fpl" href={`/v/${venue.slug}/fpl`} target="_blank" rel="noopener">
          <b>⚽ Join our Fantasy Premier League</b>
          <span className="muted small">Play against the regulars all season. Opens the official Fantasy Premier League site.</span>
        </a>
      )}
      {kinds.length > 1 && (
        <nav className="subtabs" aria-label="Filter">
          <Link href={`/v/${venue.slug}/events`} aria-current={!kind ? "page" : undefined}>All</Link>
          {kinds.map((x) => (
            <Link key={x} href={`?k=${x}`} aria-current={kind === x ? "page" : undefined}>
              {EVENT_KINDS[x].icon} {EVENT_KINDS[x].label}
            </Link>
          ))}
        </nav>
      )}
      {days.length === 0 && <div className="empty">Nothing listed yet. Check back soon.</div>}
      {days.map((d) => (
        <section key={d} className="stack" style={{ gap: 8 }}>
          <h3 style={{ fontSize: 16 }}>
            {d === today ? "Today" : d === tomorrow ? "Tomorrow" : new Date(`${d}T12:00:00Z`).toLocaleDateString("en-IE", { weekday: "long", day: "numeric", month: "long" })}
          </h3>
          {list
            .filter((o) => dayKey(o.start) === d)
            .map((o) => {
              const live = o.start <= new Date() && o.end > new Date();
              return (
                <article key={o.key} className={`card event ${o.kind}`}>
                  <div className="row" style={{ alignItems: "flex-start" }}>
                    <div style={{ minWidth: 0 }}>
                      <span className="label">{EVENT_KINDS[o.kind].icon} {o.auto ? "Top game today" : EVENT_KINDS[o.kind].label}{o.repeatWeekly ? " · every week" : ""}</span>
                      <b style={{ display: "block", fontSize: 17 }}>{o.title}</b>
                      {o.details && <span className="muted small">{o.details}</span>}
                    </div>
                    <div style={{ textAlign: "right", flexShrink: 0 }}>
                      {live ? <span className="chip crit">● On now</span> : <b className="num">{time(o.start)}</b>}
                      <div className="muted small num">until {time(o.end)}</div>
                    </div>
                  </div>
                  <div className="row small">
                    <span className="muted">{[o.where, o.coverCents ? (left.has(o.key) ? `Tickets ${eur(o.coverCents)} · ${left.get(o.key)} left` : `Entry ${eur(o.coverCents)}`) : "Free in"].filter(Boolean).join(" · ")}</span>
                    <span className="row" style={{ gap: 10 }}>
                      {left.has(o.key) && !live && <TicketBuy slug={venue.slug} eventId={o.id} at={o.start.toISOString()} priceCents={o.coverCents} left={left.get(o.key)!} />}
                      {venue.bookingSeatsPerSlot > 0 && !live && !left.has(o.key) && (
                        <Link href={`/v/${venue.slug}/book?e=${encodeURIComponent(o.key)}&t=${encodeURIComponent(o.title)}&at=${o.start.toISOString()}`}>Book a table</Link>
                      )}
                      <a href={`/v/${venue.slug}/events.ics?e=${encodeURIComponent(o.key)}`}>Add to calendar</a>
                    </span>
                  </div>
                </article>
              );
            })}
        </section>
      ))}
    </div>
  );
}
