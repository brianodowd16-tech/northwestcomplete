import { FUNCTION_KINDS, localDate } from "@round/core";
import { functions } from "@round/db/files";
import { FunctionCard } from "@/components/FunctionCard";
import { StaffNav } from "@/components/StaffNav";
import { UploadForm } from "@/components/UploadForm";
import { VenueTheme } from "@/components/VenueTheme";
import { requireStaffFor } from "@/lib/server";

export const dynamic = "force-dynamic";

/**
 * Weddings and corporate events: write the function sheet once (or attach the PDF) and it goes to
 * everyone rostered across it. Edits ask them to read it again.
 */
export default async function OfficeFunctions({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ edit?: string }> }) {
  const { slug } = await params;
  const { staff, venue } = await requireStaffFor(slug, { admin: true });
  const [list, sp] = await Promise.all([functions(venue, staff), searchParams]);
  const tz = venue.timezone, e = list.find((f) => f.id === sp.edit);
  const hm = (d: Date) => d.toLocaleTimeString("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const team = await import("@round/db/people").then((m) => m.peopleOverview(venue));
  return (
    <div className="page stack" style={{ maxWidth: 960 }}>
      <VenueTheme color={venue.brandColor} />
      <div>
        <div className="label">{venue.name}</div>
        <StaffNav setup={venue.status === "setup"} slug={slug} current="functions-office" admin />
        <h1 style={{ fontSize: 26 }}>Functions</h1>
      </div>
      <UploadForm endpoint="/api/staff/files" action="function" reset={!e} multi={["extraStaff"]} okText="Saved">
        <h3>{e ? `Edit: ${e.title}` : "New function sheet"}</h3>
        {e && <input type="hidden" name="id" value={e.id} />}
        <div className="row wrap" style={{ gap: 6 }}>
          <select name="kind" defaultValue={e?.kind ?? "wedding"}>{Object.entries(FUNCTION_KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
          <input name="title" placeholder="e.g. Murphy–Kelly wedding" defaultValue={e?.title} required style={{ flex: 1, minWidth: 200 }} />
          <input name="client" placeholder="Client / company" defaultValue={e?.client} />
        </div>
        <div className="row wrap" style={{ gap: 6 }}>
          <label className="small">Date <input type="date" name="date" defaultValue={e ? localDate(e.startsAt, tz) : localDate(new Date(), tz)} required /></label>
          <label className="small">From <input type="time" name="start" defaultValue={e ? hm(e.startsAt) : "13:00"} required /></label>
          <label className="small">To <input type="time" name="end" defaultValue={e ? hm(e.endsAt) : "23:30"} required /></label>
          <label className="small">Guests <input type="number" name="guests" min={0} defaultValue={e?.guests ?? 100} style={{ width: 80 }} /></label>
          <input name="location" placeholder="Where, e.g. Woodland ceremony + marquee" defaultValue={e?.location} style={{ flex: 1, minWidth: 200 }} />
        </div>
        <textarea name="details" rows={6} defaultValue={e?.details} placeholder={"Running order, menu, room set-up, who does what\n14:00 ceremony in the woods\n15:00 drinks reception on the lawn\n17:30 dinner: 3 courses…"} />
        <textarea name="dietary" rows={2} defaultValue={e?.dietary} placeholder="Dietary needs and allergies (counts and table numbers, not guest names)" />
        <div className="row wrap" style={{ gap: 6 }}>
          <label className="small">Function sheet (PDF or photo) <input type="file" name="file" accept="application/pdf,image/jpeg,image/png,image/webp" /></label>
          {e?.fileName && <span className="muted small">Current: {e.fileName} (attach a new one to replace it)</span>}
        </div>
        <details><summary className="small">Also share with (beyond who&apos;s rostered)</summary>
          <div className="row wrap" style={{ gap: 8, justifyContent: "flex-start" }}>{team.map((p) => <label key={p.id} className="toggle small"><input type="checkbox" name="extraStaff" value={p.id} defaultChecked={e?.extraStaff.includes(p.id)} /> {p.name}</label>)}</div>
        </details>
        <span className="muted small">It goes to everyone with a published shift during the function, and to anyone ticked above. They see it on their To do list and under Bookings › Functions, and tap to confirm they&apos;ve read it.</span>
        <button className="btn">{e ? "Save (everyone reads it again)" : "Save and share"}</button>
      </UploadForm>
      <section className="stack" style={{ gap: 10 }}>
        <h3>Coming up</h3>
        {list.length === 0 ? <div className="empty">No functions booked.</div> : list.map((f) => <FunctionCard key={f.id} f={f} tz={tz} manager editHref={`?edit=${f.id}`} />)}
      </section>
    </div>
  );
}
