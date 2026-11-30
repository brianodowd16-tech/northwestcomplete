import { COMPLAINT_CATEGORIES, COMPLAINT_SOURCES, featureOn, SOP_CATEGORIES, type SopCategory } from "@round/core";
import { complaints } from "@round/db/experience";
import { auditTemplates, quizFor, sops } from "@round/db/knowhow";
import { ActionForm } from "@/components/ActionForm";
import { ComplaintCard } from "@/components/ComplaintCard";
import { AuditRunner, SopReader } from "@/components/Experience";
import { StaffNav } from "@/components/StaffNav";
import { VenueTheme } from "@/components/VenueTheme";
import { requireStaffFor } from "@/lib/server";

export const dynamic = "force-dynamic";

/** On the floor: how we do things here (SOPs), quality checks, and guest complaints. */
export default async function Knowhow({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { staff, venue } = await requireStaffFor(slug);
  const [list, tpls, open] = await Promise.all([sops(venue, staff.id), auditTemplates(venue), featureOn(venue.features, "experience") ? complaints(venue) : Promise.resolve([])]);
  const toRead = list.filter((s) => s.mustRead && !s.read).length;
  const cats = [...new Set(list.map((s) => s.category))];
  return (
    <div className="page stack" style={{ maxWidth: 760 }}>
      <VenueTheme color={venue.brandColor} />
      <div>
        <div className="label">{venue.name}</div>
        <StaffNav setup={venue.status === "setup"} slug={slug} current="knowhow" admin={staff.role === "admin"} />
        <h1 style={{ fontSize: 26 }}>Know-how</h1>
      </div>

      <section className="stack" style={{ gap: 8 }}>
        <h3>How we do things here {toRead > 0 && <span className="chip warn">{toRead} to read</span>}</h3>
        {list.length === 0 && <div className="empty">No SOPs yet: your manager adds them in the back office.</div>}
        {cats.map((c) => (
          <div key={c} className="stack" style={{ gap: 6 }}>
            <span className="label">{SOP_CATEGORIES[c as SopCategory] ?? c}</span>
            {list.filter((s) => s.category === c).map((s) => <SopReader key={s.id} id={s.id} title={s.title} body={s.body} quiz={quizFor(s)} read={s.read} version={s.version} />)}
          </div>
        ))}
      </section>

      {featureOn(venue.features, "experience") && (
        <>
          <ActionForm endpoint="/api/staff/knowhow" action="complaint" reset okText="Logged">
            <h3>Log a complaint</h3>
            <span className="muted small">Write it down while it&apos;s fresh: even if you sorted it there and then.</span>
            <input name="summary" placeholder="What happened, in a line" required maxLength={160} />
            <div className="row wrap" style={{ gap: 6 }}>
              <select name="category">{Object.entries(COMPLAINT_CATEGORIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
              <select name="source">{Object.entries(COMPLAINT_SOURCES).filter(([k]) => k !== "feedback" && k !== "review").map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
              <input name="orderNumber" inputMode="numeric" placeholder="Order # (optional)" style={{ width: 140 }} />
            </div>
            <div className="row wrap" style={{ gap: 6 }}><input name="guestName" placeholder="Guest or table (optional)" /><input name="contact" placeholder="Phone or email to follow up (optional)" /></div>
            <textarea name="detail" rows={2} placeholder="More detail, and anything you already did" />
            <label className="toggle small"><input type="checkbox" name="high" /> Urgent (the manager is emailed now). Allergy and safety are always urgent.</label>
            <button className="btn">Log it</button>
          </ActionForm>
          {open.length > 0 && <section className="stack" style={{ gap: 8 }}><h3>Open complaints</h3>{open.map((r) => <ComplaintCard key={r.c.id} r={r} />)}</section>}
        </>
      )}

      <section className="panel stack">
        <h3>Run a quality check</h3>
        <AuditRunner templates={tpls.map((x) => ({ id: x.id, name: x.name, items: x.items }))} />
      </section>
    </div>
  );
}
