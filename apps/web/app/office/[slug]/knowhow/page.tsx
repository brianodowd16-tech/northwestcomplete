import { SOP_CATEGORIES, type SopCategory } from "@round/core";
import { auditHistory, auditTemplates, sops } from "@round/db/knowhow";
import { ActionButton } from "@/components/ActionButton";
import { ActionForm } from "@/components/ActionForm";
import { StaffNav } from "@/components/StaffNav";
import { VenueTheme } from "@/components/VenueTheme";
import { requireStaffFor } from "@/lib/server";

export const dynamic = "force-dynamic";

/** The manager's side of Know-how: write SOPs (with a quiz), see who's read them, and the audit results. */
export default async function KnowhowOffice({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ edit?: string }> }) {
  const { slug } = await params;
  const { staff, venue } = await requireStaffFor(slug, { admin: true });
  const [list, tpls, hist, sp] = await Promise.all([sops(venue, staff.id), auditTemplates(venue), auditHistory(venue), searchParams]);
  const editing = list.find((s) => s.id === sp.edit);
  const quizText = editing ? editing.quiz.map((q) => [q.q, ...q.options].join(" | ")).join("\n") : "";
  return (
    <div className="page stack" style={{ maxWidth: 1000 }}>
      <VenueTheme color={venue.brandColor} />
      <div>
        <div className="label">{venue.name}</div>
        <StaffNav setup={venue.status === "setup"} slug={slug} current="sops" admin={staff.role === "admin"} />
        <h1 style={{ fontSize: 26 }}>SOPs and audits</h1>
      </div>

      <section className="panel stack">
        <h3>Standard operating procedures</h3>
        {list.length === 0 ? <span className="muted small">Write down how things are done here: changing a keg, cashing up, a room turn, handling an allergy order. Staff read them on their phone; edits ask everyone to read again.</span> : (
          <table><thead><tr><th>SOP</th><th>Read (this version)</th><th /></tr></thead><tbody>{list.map((s) => (
            <tr key={s.id}><td>{s.title}<div className="muted small">{SOP_CATEGORIES[s.category as SopCategory] ?? s.category} · v{s.version}{s.quiz.length ? ` · ${s.quiz.length}-question quiz` : ""}{s.mustRead ? " · must read" : ""}</div></td>
              <td><span className={`chip ${s.readBy >= s.team ? "ok" : "warn"}`}>{s.readBy} of {s.team}</span></td>
              <td className="r"><a className="btn sm ghost" href={`?edit=${s.id}`}>Edit</a> <ActionButton url="/api/staff/knowhow" body={{ action: "sop-archive", id: s.id }} label="Archive" ghost confirmText="Archive this SOP?" /></td></tr>
          ))}</tbody></table>
        )}
        <ActionForm endpoint="/api/staff/knowhow" action="sop-save" reset={!editing} className="stack" okText="Saved">
          <h3>{editing ? `Edit: ${editing.title}` : "New SOP"}</h3>
          {editing && <input type="hidden" name="id" value={editing.id} />}
          <div className="row wrap" style={{ gap: 6 }}><input name="title" placeholder="e.g. Changing a keg" defaultValue={editing?.title} required style={{ flex: 1 }} /><select name="category" defaultValue={editing?.category ?? "bar"}>{Object.entries(SOP_CATEGORIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
          <textarea name="body" rows={8} placeholder={"1. Turn off the gas at the cylinder\n2. …"} defaultValue={editing?.body} required />
          <label className="field">Quiz (optional): one question per line, the right answer first
            <textarea name="quiz" rows={3} placeholder={"Which comes first? | Turn off the gas | Disconnect the coupler"} defaultValue={quizText} />
          </label>
          <label className="toggle small"><input type="checkbox" name="mustRead" defaultChecked={editing?.mustRead ?? true} /> Everyone must read it (part of getting started)</label>
          <button className="btn">{editing ? "Save (everyone reads it again)" : "Save"}</button>
        </ActionForm>
      </section>

      <section className="panel stack">
        <h3>Quality audits</h3>
        {hist.trend.length > 0 && <div className="row wrap" style={{ gap: 6, justifyContent: "flex-start" }}>{hist.trend.map((x) => <span key={x.id} className={`chip ${x.latest >= 85 ? "ok" : "bad"}`}>{x.name}: {x.latest}% (avg {x.avg5}%, {x.count} runs)</span>)}</div>}
        {hist.runs.length > 0 && <table><tbody>{hist.runs.slice(0, 15).map(({ run, name, by }) => (
          <tr key={run.id}><td>{name}<div className="muted small">{run.createdAt.toLocaleString("en-IE", { timeZone: venue.timezone, day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })} · {by}</div></td>
            <td className="small">{run.answers.filter((a) => a.answer === "no").map((a) => `${a.critical ? "⚠ " : ""}${a.text}${a.note ? ` (${a.note})` : ""}`).join("; ") || "All good"}</td>
            <td className="r"><span className={`chip ${run.passed ? "ok" : "bad"}`}>{run.score}%</span></td></tr>
        ))}</tbody></table>}
        <span className="muted small">Staff run these from Know-how on their phone. Pass mark 85%; any failed critical item fails the audit and emails you. Failed items go to Fix when Maintenance is on.</span>
        {tpls.map((x) => <div key={x.id} className="row small"><span>{x.name} · {x.items.length} items, {x.items.filter((i) => i.critical).length} critical</span><ActionButton url="/api/staff/knowhow" body={{ action: "audit-archive", id: x.id }} label="Remove" ghost /></div>)}
        {tpls.length === 0 && <ActionButton url="/api/staff/knowhow" body={{ action: "audit-starter" }} label="Add the starter forms (bar, toilets, bedroom, mystery guest)" />}
        <ActionForm endpoint="/api/staff/knowhow" action="audit-template" reset className="stack" okText="Saved">
          <input name="name" placeholder="New audit form, e.g. Beer garden" required />
          <textarea name="items" rows={4} placeholder={"One item per line. Start with ! for critical, * or ** for more weight.\n! Fire exit clear\n** Tables wiped\nAshtrays emptied"} required />
          <button className="btn sm" style={{ alignSelf: "flex-start" }}>Save form</button>
        </ActionForm>
      </section>
    </div>
  );
}
