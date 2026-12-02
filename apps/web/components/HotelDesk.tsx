import { HK_STATUS, localDate, sameGuest, zonedToUtc, type HkStatus } from "@round/core";
import { connection, partnerBookings } from "@round/db/connect";
import { board, frontDesk, occupancyAhead } from "@round/db/rooms";
import type { Venue } from "@round/db/services";
import Link from "next/link";
import { ActionButton } from "@/components/ActionButton";
import { ActionForm } from "@/components/ActionForm";
import { HK_CHIP } from "@/components/RoomBits";
import { secretsKey } from "@/lib/server";

const hm = (d: Date | null, tz: string) => (d ? d.toLocaleTimeString("en-IE", { hour: "2-digit", minute: "2-digit", timeZone: tz }) : "");
const dayStart = (venue: Venue, offset: number) => zonedToUtc(`${localDate(new Date(Date.now() + offset * 86_400_000), venue.timezone)}T00:00`, venue.timezone);
const spaName = (items: string[]) => items[0] ?? "Spa booking";

/** PMS front desk: Mews sync, the week's occupancy, today's arrivals (with their spa times), departures and who's in. */
export async function FrontDeskView({ venue, spaHref }: { venue: Venue; spaHref: string }) {
  const tz = venue.timezone, start = dayStart(venue, 0);
  const [fd, rooms, occ, mews, spa] = await Promise.all([frontDesk(venue), board(venue), occupancyAhead(venue), connection(venue, "mews", secretsKey()).catch(() => null), partnerBookings(venue, start, new Date(start.getTime() + 86_400_000))]);
  const today = localDate(new Date(), tz);
  const Status = ({ s }: { s: string }) => <span className={`chip ${HK_CHIP[s as HkStatus]}`}>{HK_STATUS[s as HkStatus]}</span>;
  const Mews = () => <span className="chip" title="From Mews: check in and out in Mews">Mews</span>;
  const SpaChips = ({ name }: { name: string }) => {
    const mine = spa.filter((b) => sameGuest(name, b.guestName));
    return mine.length ? <div className="row wrap" style={{ gap: 4, justifyContent: "flex-start", marginTop: 4 }}>{mine.map((b) => <Link key={b.id} href={spaHref} className="chip plain small">🧖 {hm(b.startsAt, tz)} {spaName(b.items)}</Link>)}</div> : null;
  };
  const max = Math.max(1, occ.rooms);
  return (
    <>
      <div className="stack" style={{ gap: 4 }}>
        <div className="row" style={{ gap: 8, justifyContent: "flex-start" }}>
          {mews ? <span className="chip ok">● Mews connected</span> : <span className="chip plain">Mews not connected</span>}
          {mews && <ActionButton url="/api/staff/rooms" body={{ action: "mews-sync" }} label="Sync now" ghost />}
        </div>
        <span className="muted small">{mews ? "Bookings sync every 15 minutes. Check Mews guests in and out in Mews: rooms here follow it." : "Connect Mews under Set-up › Integrations to bring bookings in automatically."}</span>
      </div>
      <div className="kpis">
        <div className="kpi"><span className="label">Arrivals</span><b className="num">{fd.arrivals.length}</b></div>
        <div className="kpi"><span className="label">Departures</span><b className="num">{fd.departures.length}</b></div>
        <div className="kpi"><span className="label">In house</span><b className="num">{fd.inHouse.length}</b></div>
        <div className="kpi"><span className="label">Rooms ready</span><b className="num">{rooms.filter((r) => r.hkStatus === "inspected" && !r.occupied).length} of {rooms.length}</b></div>
      </div>
      <section className="panel stack">
        <h3>Next 7 nights</h3>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(7, 1fr)", gap: 6, alignItems: "end" }}>
          {occ.nights.map((n, i) => (
            <div key={n.date} className="stack" style={{ gap: 3, textAlign: "center" }}>
              <div style={{ height: 18 + Math.round((52 * n.rooms) / max), background: "var(--brand, #1f4e3d)", opacity: 0.35 + (0.65 * n.rooms) / max, borderRadius: 6 }} />
              <b className="small num">{n.rooms}/{occ.rooms}</b>
              <span className="muted small">{i ? new Date(n.date + "T12:00:00Z").toLocaleDateString("en-IE", { weekday: "short" }) : "Tonight"}</span>
            </div>
          ))}
        </div>
      </section>
      <section className="panel stack">
        <h3>Arriving today</h3>
        {fd.arrivals.length === 0 ? <div className="muted small">No more arrivals today.</div> : <table><tbody>{fd.arrivals.map(({ s, room, hk }) => <tr key={s.id}><td><b>{s.guestName}</b> · {room}<div className="muted small">{s.adults} adults · until {s.departure}{s.note ? ` · ${s.note}` : ""}</div><SpaChips name={s.guestName} /></td><td><Status s={hk} /></td><td className="r">{s.source === "mews" ? <Mews /> : <span className="row" style={{ gap: 4, justifyContent: "flex-end" }}><ActionButton url="/api/staff/rooms" body={{ action: "checkin", id: s.id }} label="Check in" /><ActionButton url="/api/staff/rooms" body={{ action: "cancel", id: s.id }} label="Cancel" ghost confirmText="Cancel this booking?" /></span>}</td></tr>)}</tbody></table>}
      </section>
      <section className="panel stack">
        <h3>Leaving today</h3>
        {fd.departures.length === 0 ? <div className="muted small">No more departures today.</div> : <table><tbody>{fd.departures.map(({ s, room }) => <tr key={s.id}><td><b>{s.guestName}</b> · {room}</td><td className="r">{s.source === "mews" ? <Mews /> : <ActionButton url="/api/staff/rooms" body={{ action: "checkout", id: s.id }} label="Check out" />}</td></tr>)}</tbody></table>}
        <span className="muted small">Settle food and drink before they leave: room charges post to the guest&apos;s Mews bill. Checking out puts the room on the housekeeping list.</span>
      </section>
      <section className="panel stack">
        <h3>In house ({fd.inHouse.length})</h3>
        {fd.inHouse.length === 0 ? <div className="muted small">Nobody checked in.</div> : <table><tbody>{fd.inHouse.map(({ s, room }) => <tr key={s.id}><td>{s.guestName} · {room}<div className="muted small">until {s.departure}</div><SpaChips name={s.guestName} /></td><td className="r">{s.source === "mews" ? <Mews /> : s.departure !== today && <ActionButton url="/api/staff/rooms" body={{ action: "checkout", id: s.id }} label="Leaving early" ghost confirmText={`Check ${s.guestName} out of ${room} now?`} />}</td></tr>)}</tbody></table>}
      </section>
      <details className="panel">
        <summary><b>Walk-in or phone booking</b></summary>
        <ActionForm endpoint="/api/staff/rooms" action="stay" reset okText="Booked" className="stack">
          <div className="row wrap" style={{ gap: 6 }}>
            <select name="roomId" required>{rooms.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select>
            <input name="guestName" placeholder="Guest surname" required />
            <label className="small">Arrive <input type="date" name="arrival" defaultValue={today} required /></label>
            <label className="small">Leave <input type="date" name="departure" required /></label>
            <label className="small">Adults <input type="number" name="adults" min={1} max={12} defaultValue={2} style={{ width: 60 }} /></label>
          </div>
          <input name="note" placeholder="Note, e.g. late arrival, anniversary (no card or ID details)" />
          <button className="btn sm" style={{ alignSelf: "flex-start" }}>Book</button>
          <span className="muted small">{mews ? "For rooms you don't sell through Mews." : "For walk-ins and phone bookings."} No double-booking. Guest names are cleared 90 days after they leave.</span>
        </ActionForm>
      </details>
    </>
  );
}

const H0 = 8, H1 = 22;

/** Spa and activities from Trybe: a timeline per treatment or facility, the day's list, and in-house guests with nothing booked. */
export async function SpaView({ venue, day, base, pmsHref }: { venue: Venue; day: number; base: string; pmsHref: string }) {
  const tz = venue.timezone, start = dayStart(venue, day);
  const [list, trybe, fd] = await Promise.all([partnerBookings(venue, start, new Date(start.getTime() + 86_400_000)), connection(venue, "trybe", secretsKey()).catch(() => null), frontDesk(venue, localDate(new Date(start.getTime() + 12 * 3_600_000), tz))]);
  const stays = [...fd.arrivals, ...fd.inHouse];
  const stayOf = (name: string) => stays.find((x) => sameGuest(x.s.guestName, name));
  const hours = (d: Date | null) => { if (!d) return H0; const [h, m] = hm(d, tz).split(":").map(Number); return h + m / 60; };
  const pct = (h: number) => Math.max(0, Math.min(100, ((h - H0) / (H1 - H0)) * 100));
  const lanes = [...new Set(list.map((b) => spaName(b.items)))];
  const nowH = day === 0 ? hours(new Date()) : -1;
  const noSpa = day === 0 ? stays.filter((x) => !list.some((b) => sameGuest(x.s.guestName, b.guestName))) : [];
  return (
    <>
      <div className="stack" style={{ gap: 4 }}>
        <div className="row" style={{ gap: 8, justifyContent: "flex-start" }}>
          {trybe ? <span className="chip ok">● Trybe connected</span> : <span className="chip plain">Trybe not connected</span>}
          {trybe && <ActionButton url="/api/staff/rooms" body={{ action: "trybe-sync" }} label="Sync now" ghost />}
        </div>
        <span className="muted small">{trybe ? "Spa, hot tub and activity bookings from Trybe: they update live and every hour. Change or cancel them in Trybe." : "Connect Trybe under Set-up › Integrations to see spa bookings here."}</span>
      </div>
      <div className="row" style={{ gap: 6, justifyContent: "flex-start" }}>
        {["Today", "Tomorrow"].map((l, i) => <Link key={l} href={i ? `${base}?day=1` : base} className={`btn sm ${day === i ? "" : "ghost"}`}>{l}</Link>)}
      </div>
      <div className="kpis">
        <div className="kpi"><span className="label">Bookings</span><b className="num">{list.length}</b></div>
        <div className="kpi"><span className="label">Hotel guests</span><b className="num">{list.filter((b) => stayOf(b.guestName)).length}</b></div>
        <div className="kpi"><span className="label">Day visitors</span><b className="num">{list.filter((b) => !stayOf(b.guestName)).length}</b></div>
      </div>
      {lanes.length > 0 && (
        <section className="panel stack">
          <h3>{day ? "Tomorrow" : "Today"} by treatment</h3>
          <div style={{ overflowX: "auto" }}><div style={{ minWidth: 560 }}>
            <div style={{ display: "grid", gridTemplateColumns: "130px 1fr" }}><span /><div style={{ position: "relative", height: 18 }}>{Array.from({ length: (H1 - H0) / 2 }, (_, i) => <span key={i} className="muted small num" style={{ position: "absolute", left: `${pct(H0 + i * 2)}%`, transform: i ? "translateX(-50%)" : undefined }}>{H0 + i * 2}</span>)}</div></div>
            {lanes.map((lane) => (
              <div key={lane} style={{ display: "grid", gridTemplateColumns: "130px 1fr", alignItems: "center", borderTop: "1px solid var(--line)" }}>
                <span className="small"><b>{lane}</b></span>
                <div style={{ position: "relative", height: 44 }}>
                  {nowH > H0 && nowH < H1 && <div title="Now" style={{ position: "absolute", left: `${pct(nowH)}%`, top: 0, bottom: 0, borderLeft: "2px solid var(--crit)" }} />}
                  {list.filter((b) => spaName(b.items) === lane).map((b) => {
                    const a = hours(b.startsAt), z = b.endsAt ? hours(b.endsAt) : a + 1;
                    return <div key={b.id} title={`${hm(b.startsAt, tz)} ${b.guestName}`} style={{ position: "absolute", left: `${pct(a)}%`, width: `calc(${Math.max(4, pct(z) - pct(a))}% - 3px)`, top: 6, bottom: 6, borderRadius: 7, padding: "2px 6px", overflow: "hidden", whiteSpace: "nowrap", fontSize: 12, background: stayOf(b.guestName) ? "var(--warn-bg)" : "var(--sunk)", border: "1px solid var(--line)" }}><b>{hm(b.startsAt, tz)}</b> {b.guestName}</div>;
                  })}
                </div>
              </div>
            ))}
          </div></div>
          <span className="muted small">Shaded: staying with us. Grey: day visitors.</span>
        </section>
      )}
      <section className="panel stack">
        <h3>Bookings</h3>
        {list.length === 0 ? <div className="muted small">No spa bookings {day ? "tomorrow" : "today"}.</div> : (
          <table><tbody>{list.map((b) => { const s = stayOf(b.guestName); return (
            <tr key={b.id}><td className="num"><b>{hm(b.startsAt, tz)}</b></td><td><b>{b.items.join(", ") || "Spa booking"}</b><div className="muted small">{b.guestName}{b.ref ? ` · ${b.ref}` : ""} · {s ? <Link href={pmsHref}>🛏 {s.room}</Link> : "day visitor"}</div></td><td className="r"><span className="chip">Trybe</span></td></tr>
          ); })}</tbody></table>
        )}
      </section>
      {noSpa.length > 0 && (
        <section className="panel stack">
          <h3>No spa booked yet</h3>
          <span className="small">{noSpa.map((x) => `${x.s.guestName} (${x.room})`).join(", ")}</span>
          <span className="muted small">Mention the spa at check-in: guests book it in the app, which opens your Trybe booking page.</span>
        </section>
      )}
      <span className="muted small">Trybe takes the spa payments. Food and drink in the spa go through the Till as usual.</span>
    </>
  );
}
