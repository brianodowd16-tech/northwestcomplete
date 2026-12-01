import { board, lostItems, openRequests } from "@round/db/rooms";
import { notFound } from "next/navigation";
import { ActionButton } from "@/components/ActionButton";
import { ActionForm } from "@/components/ActionForm";
import { RequestForm, RequestList, RoomCard } from "@/components/RoomBits";
import { StaffNav } from "@/components/StaffNav";
import { VenueTheme } from "@/components/VenueTheme";
import { requireStaffFor } from "@/lib/server";

export const dynamic = "force-dynamic";

/** Housekeeping on the phone: my rooms in order, guest requests, lost property. Supervisors see every room to inspect. */
export default async function Rooms({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { staff, venue } = await requireStaffFor(slug);
  if (venue.kind !== "hotel") notFound();
  const manager = staff.role === "admin";
  const [all, reqs, lost] = await Promise.all([board(venue), openRequests(venue), lostItems(venue)]);
  const mine = all.filter((r) => r.task?.assignedTo === staff.id && r.task.status !== "inspected").sort((a, b) => a.task!.priority - b.task!.priority);
  const toInspect = manager ? all.filter((r) => r.task && r.hkStatus === "clean" && (r.task.status === "done" || r.task.kind === "inspect")) : [];
  return (
    <div className="page stack" style={{ maxWidth: 820 }}>
      <VenueTheme color={venue.brandColor} />
      <div>
        <div className="label">{venue.name}</div>
        <StaffNav setup={venue.status === "setup"} slug={slug} current="rooms" admin={manager} />
        <h1 style={{ fontSize: 26 }}>Rooms</h1>
      </div>
      <section className="stack" style={{ gap: 8 }}>
        <h3>My rooms today ({mine.length})</h3>
        {mine.length === 0 ? <div className="empty">No rooms with you today.</div> : mine.map((r) => <RoomCard key={r.id} r={r} manager={manager} me={staff.id} />)}
      </section>
      {toInspect.length > 0 && <section className="stack" style={{ gap: 8 }}><h3>Ready to inspect ({toInspect.length})</h3>{toInspect.map((r) => <RoomCard key={r.id} r={r} manager me={staff.id} />)}</section>}
      <section className="panel stack">
        <h3>Guest requests</h3>
        <RequestList list={reqs} />
        <RequestForm rooms={all.map((r) => ({ id: r.id, name: r.name }))} />
      </section>
      <section className="panel stack">
        <h3>Lost property</h3>
        <ActionForm endpoint="/api/staff/rooms" action="lost" reset className="row wrap" okText="Logged">
          <input name="description" placeholder="What, e.g. Blue scarf" required style={{ flex: 1, minWidth: 160 }} />
          <select name="roomId"><option value="">Not in a room</option>{all.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select>
          <input name="foundWhere" placeholder="Where exactly (optional)" />
          <button className="btn sm">Log it</button>
        </ActionForm>
        {lost.filter((l) => l.status === "stored").length > 0 && <table><tbody>{lost.filter((l) => l.status === "stored").map((l) => (
          <tr key={l.id}><td>{l.description}<div className="muted small">{[l.room, l.foundWhere, l.by, l.createdAt.toLocaleDateString("en-IE")].filter(Boolean).join(" · ")}</div></td>
            <td className="r">{manager && <details><summary className="small">Close</summary><ActionForm endpoint="/api/staff/rooms" action="lost-close" className="stack" okText="Closed"><input type="hidden" name="id" value={l.id} /><select name="status"><option value="returned">Returned</option>{l.canDispose && <option value="disposed">Disposed of (kept 90 days)</option>}</select><input name="outcome" placeholder="To whom and how" required /><button className="btn sm">Save</button></ActionForm></details>}</td></tr>
        ))}</tbody></table>}
      </section>
    </div>
  );
}
