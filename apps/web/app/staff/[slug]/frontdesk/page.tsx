import { localDate } from "@round/core";
import { board, frontDesk } from "@round/db/rooms";
import { notFound } from "next/navigation";
import { ActionButton } from "@/components/ActionButton";
import { ActionForm } from "@/components/ActionForm";
import { HK_CHIP } from "@/components/RoomBits";
import { StaffNav } from "@/components/StaffNav";
import { VenueTheme } from "@/components/VenueTheme";
import { requireStaffFor, secretsKey } from "@/lib/server";
import { connection } from "@round/db/connect";
import { HK_STATUS, type HkStatus } from "@round/core";

export const dynamic = "force-dynamic";

/** The front desk: today's arrivals (with room readiness), departures, who's in, and new bookings. */
export default async function FrontDesk({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { staff, venue } = await requireStaffFor(slug);
  if (venue.kind !== "hotel") notFound();
  const [fd, rooms, mews] = await Promise.all([frontDesk(venue), board(venue), connection(venue, "mews", secretsKey()).catch(() => null)]);
  const today = localDate(new Date(), venue.timezone);
  const Mews = () => <span className="chip" title="Synced from Mews: check in and out in Mews">Mews</span>;
  const Status = ({ s }: { s: string }) => <span className={`chip ${HK_CHIP[s as HkStatus]}`}>{HK_STATUS[s as HkStatus]}</span>;
  return (
    <div className="page stack" style={{ maxWidth: 900 }}>
      <VenueTheme color={venue.brandColor} />
      <div>
        <div className="label">{venue.name}</div>
        <StaffNav setup={venue.status === "setup"} slug={slug} current="frontdesk" admin={staff.role === "admin"} />
        <div className="row" style={{ justifyContent: "space-between", alignItems: "center" }}>
          <h1 style={{ fontSize: 26 }}>Front desk</h1>
          {mews && <ActionButton url="/api/staff/rooms" body={{ action: "mews-sync" }} label="Sync from Mews" ghost />}
        </div>
        {mews && <div className="muted small">Mews bookings sync every 15 minutes. Check Mews guests in and out in Mews: rooms here follow it.</div>}
      </div>
      <div className="kpis">
        <div className="kpi"><span className="label">Arrivals</span><b className="num">{fd.arrivals.length}</b></div>
        <div className="kpi"><span className="label">Departures</span><b className="num">{fd.departures.length}</b></div>
        <div className="kpi"><span className="label">In house</span><b className="num">{fd.inHouse.length}</b></div>
        <div className="kpi"><span className="label">Rooms ready</span><b className="num">{rooms.filter((r) => r.hkStatus === "inspected" && !r.occupied).length} of {rooms.length}</b></div>
      </div>
      <section className="panel stack">
        <h3>Arriving today</h3>
        {fd.arrivals.length === 0 ? <div className="muted small">No more arrivals today.</div> : <table><tbody>{fd.arrivals.map(({ s, room, hk }) => <tr key={s.id}><td><b>{s.guestName}</b> · {room}<div className="muted small">{s.adults} adults · until {s.departure}{s.note ? ` · ${s.note}` : ""}</div></td><td><Status s={hk} /></td><td className="r">{s.source === "mews" ? <Mews /> : <span className="row" style={{ gap: 4, justifyContent: "flex-end" }}><ActionButton url="/api/staff/rooms" body={{ action: "checkin", id: s.id }} label="Check in" /><ActionButton url="/api/staff/rooms" body={{ action: "cancel", id: s.id }} label="Cancel" ghost confirmText="Cancel this booking?" /></span>}</td></tr>)}</tbody></table>}
      </section>
      <section className="panel stack">
        <h3>Leaving today</h3>
        {fd.departures.length === 0 ? <div className="muted small">No more departures today.</div> : <table><tbody>{fd.departures.map(({ s, room }) => <tr key={s.id}><td><b>{s.guestName}</b> · {room}</td><td className="r">{s.source === "mews" ? <Mews /> : <ActionButton url="/api/staff/rooms" body={{ action: "checkout", id: s.id }} label="Check out" />}</td></tr>)}</tbody></table>}
        <span className="muted small">Settle food and drink before they leave: room charges and the bill are on the Till. Checking out puts the room on the housekeeping list.</span>
      </section>
      <section className="panel stack">
        <h3>In house ({fd.inHouse.length})</h3>
        {fd.inHouse.length === 0 ? <div className="muted small">Nobody checked in.</div> : <table><tbody>{fd.inHouse.map(({ s, room }) => <tr key={s.id}><td>{s.guestName} · {room}</td><td className="small muted">until {s.departure}</td><td className="r">{s.source === "mews" ? <Mews /> : s.departure !== today && <ActionButton url="/api/staff/rooms" body={{ action: "checkout", id: s.id }} label="Leaving early" ghost confirmText={`Check ${s.guestName} out of ${room} now?`} />}</td></tr>)}</tbody></table>}
      </section>
      <ActionForm endpoint="/api/staff/rooms" action="stay" reset okText="Booked">
        <h3>New booking</h3>
        <div className="row wrap" style={{ gap: 6 }}>
          <select name="roomId" required>{rooms.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select>
          <input name="guestName" placeholder="Guest surname" required />
          <label className="small">Arrive <input type="date" name="arrival" defaultValue={today} required /></label>
          <label className="small">Leave <input type="date" name="departure" required /></label>
          <label className="small">Adults <input type="number" name="adults" min={1} max={12} defaultValue={2} style={{ width: 60 }} /></label>
        </div>
        <input name="note" placeholder="Note, e.g. late arrival, anniversary (no card or ID details)" />
        <button className="btn sm" style={{ alignSelf: "flex-start" }}>Book</button>
        <span className="muted small">{mews ? "Mews bookings arrive by themselves: use this only for rooms you don't sell through Mews." : "This is for walk-ins and phone bookings. Connect Mews in Set-up to bring its bookings in automatically."} Guest names are cleared 90 days after they leave.</span>
      </ActionForm>
    </div>
  );
}
