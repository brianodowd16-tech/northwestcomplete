import { HK_STATUS, localDate, type HkStatus } from "@round/core";
import { board, lostItems, openRequests } from "@round/db/rooms";
import { notFound } from "next/navigation";
import { ActionButton } from "@/components/ActionButton";
import { ActionForm } from "@/components/ActionForm";
import { RequestForm, RequestList, RoomCard } from "@/components/RoomBits";
import { StaffNav } from "@/components/StaffNav";
import { UploadForm } from "@/components/UploadForm";
import { VenueTheme } from "@/components/VenueTheme";
import { requireStaffFor } from "@/lib/server";

export const dynamic = "force-dynamic";

/** The housekeeping board for the manager: every room's status, today's plan, rooms set-up and lost property. */
export default async function OfficeRooms({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { staff, venue } = await requireStaffFor(slug, { admin: true });
  if (venue.kind !== "hotel") notFound();
  const rooms = await board(venue);
  const day = localDate(new Date(), venue.timezone);
  const { weekRota } = await import("@round/db/rota");
  const team = (await import("@round/db/people").then((m) => m.peopleOverview(venue))).map((p) => ({ id: p.id, name: p.name }));
  const rota = await weekRota(venue, day).catch(() => null);
  const onToday = new Set((rota?.shifts ?? []).filter((s) => s.published && localDate(s.startsAt, venue.timezone) === day).map((s) => s.staffId));
  const [lost, reqs] = await Promise.all([lostItems(venue), openRequests(venue)]);
  const count = (s: HkStatus) => rooms.filter((r) => r.hkStatus === s).length;
  const left = rooms.filter((r) => r.task && r.task.status !== "inspected").length;
  return (
    <div className="page stack" style={{ maxWidth: 1100 }}>
      <VenueTheme color={venue.brandColor} />
      <div>
        <div className="label">{venue.name}</div>
        <StaffNav setup={venue.status === "setup"} slug={slug} current="rooms-office" admin />
        <h1 style={{ fontSize: 26 }}>Rooms and housekeeping</h1>
      </div>
      <div className="kpis">
        {(["dirty", "cleaning", "clean", "inspected", "out_of_order"] as HkStatus[]).map((s) => <div key={s} className="kpi"><span className="label">{HK_STATUS[s]}</span><b className="num">{count(s)}</b></div>)}
      </div>
      <UploadForm endpoint="/api/staff/rooms" action="plan" reset={false} multi={["ids"]} okText="Planned">
        <h3>Plan today ({left} room{left === 1 ? "" : "s"} still to finish)</h3>
        <span className="muted small">Shares today&apos;s departures, stayovers and checks across who you pick, most urgent first and balanced by room size. Run it again after more check-outs: rooms already given out keep their housekeeper.</span>
        <div className="row wrap" style={{ gap: 10, justifyContent: "flex-start" }}>{team.map((p) => <label key={p.id} className="toggle small"><input type="checkbox" name="ids" value={p.id} defaultChecked={onToday.has(p.id)} /> {p.name}{onToday.has(p.id) ? " (on today)" : ""}</label>)}</div>
        <button className="btn" style={{ alignSelf: "flex-start" }}>Share out the rooms</button>
      </UploadForm>
      <section className="panel stack">
        <h3>Guest requests ({reqs.length})</h3>
        <RequestList list={reqs} />
        <RequestForm rooms={rooms.map((r) => ({ id: r.id, name: r.name }))} />
      </section>
      <section className="stack" style={{ gap: 8 }}>
        <h3>All rooms</h3>
        {rooms.length === 0 ? <div className="empty">Add your rooms below.</div> : (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(250px, 1fr))", gap: 10 }}>
            {rooms.map((r) => (
              <div key={r.id} className="stack" style={{ gap: 4 }}>
                <RoomCard r={r} manager me={staff.id} />
                <div className="row wrap" style={{ gap: 4, justifyContent: "flex-start" }}>
                  {r.task && r.task.status !== "inspected" && <details><summary className="small">Reassign</summary><ActionForm endpoint="/api/staff/rooms" action="reassign" className="row" okText="Reassigned"><input type="hidden" name="id" value={r.task.id} /><select name="staffId">{team.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select><button className="btn sm ghost">Save</button></ActionForm></details>}
                  {r.hkStatus === "out_of_order" ? <ActionButton url="/api/staff/rooms" body={{ action: "ooo", id: r.id, on: "0" }} label="Back in service" ghost /> : <details><summary className="small">Out of order</summary><ActionForm endpoint="/api/staff/rooms" action="ooo" className="row" okText="Saved"><input type="hidden" name="id" value={r.id} /><input type="hidden" name="on" value="1" /><input name="reason" placeholder="Why" required /><button className="btn sm ghost">Save</button></ActionForm></details>}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
      <ActionForm endpoint="/api/staff/rooms" action="room-save" reset className="row wrap" okText="Added">
        <input name="name" placeholder="Room, e.g. Oak Treehouse" required />
        <input name="area" placeholder="Area, e.g. Woods" />
        <input name="roomType" placeholder="Type, e.g. Treehouse for 2" />
        <label className="small">Cleaning size <input name="credits" type="number" min={1} max={40} defaultValue={10} style={{ width: 60 }} /></label>
        <button className="btn sm">Add room</button>
      </ActionForm>
      {lost.length > 0 && <section className="panel stack"><h3>Lost property</h3><table><tbody>{lost.slice(0, 20).map((l) => <tr key={l.id}><td>{l.description}<div className="muted small">{[l.room, l.foundWhere, l.by, l.createdAt.toLocaleDateString("en-IE")].filter(Boolean).join(" · ")}</div></td><td><span className={`chip ${l.status === "stored" ? "warn" : "ok"}`}>{l.status}</span>{l.outcome && <div className="muted small">{l.outcome}</div>}</td></tr>)}</tbody></table></section>}
    </div>
  );
}
