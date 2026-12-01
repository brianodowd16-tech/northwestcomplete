import { DOC_CATEGORIES } from "@round/core";
import type { employeeFile } from "@round/db/files";
import { ActionButton } from "./ActionButton";
import { UploadForm } from "./UploadForm";

type File = Awaited<ReturnType<typeof employeeFile>>;
const d = (x: Date | string | null | undefined) => (x ? new Date(x).toLocaleDateString("en-IE", { day: "numeric", month: "short", year: "numeric" }) : "");
const Signed = ({ s }: { s: { by: string; at: Date } | null }) => (s ? <span className="chip ok" title={`Signed off by ${s.by}`}>✓ HR {d(s.at)}</span> : null);

/** One person's file. `hr` shows sign-off and HR-only uploads; the employee sees their own file without them. */
export function EmployeeFile({ f, hr, self, tz }: { f: File; hr: boolean; self: boolean; tz: string }) {
  const so = (kind: string, ref: string, label = "Sign off") => (hr ? <ActionButton url="/api/staff/files" body={{ action: "signoff", staffId: f.person.id, kind, ref }} label={label} ghost /> : null);
  return (
    <div className="stack" style={{ gap: 14 }}>
      <section className="panel stack" style={{ gap: 4 }}>
        <h3>{f.person.name}</h3>
        <span className="muted small">{f.person.email} · {f.person.role === "admin" ? "Manager" : "Staff"}{hr ? ` · €${(f.person.rateCents / 100).toFixed(2)}/h` : ""}</span>
        <span className="small">Contract: {f.contract ? (f.contract.signedAt ? `signed ${d(f.contract.signedAt)}` : "issued, waiting to sign") : "none yet"} · Right to work: {f.person.rightToWork ? `${f.person.rightToWork}${f.person.rtwExpires ? ` to ${f.person.rtwExpires}` : ""}` : "not recorded"} · Emergency contact: {f.person.emergency ?? "none"}</span>
        <span className="small">Holiday earned {f.leave.holidayHoursEarned} h · {f.leave.annualDaysBooked} days booked · {f.leave.sickDaysUsed} sick days this year</span>
      </section>

      <section className="panel stack">
        <h3>Documents</h3>
        {f.documents.length === 0 ? <div className="empty">Nothing on file yet.</div> : (
          <table><tbody>{f.documents.map((x) => (
            <tr key={x.id}>
              <td><a href={`/api/staff/files/doc/${x.id}`} target="_blank">{x.title}</a><div className="muted small">{x.categoryName} · {d(x.createdAt)}{x.expiresOn ? ` · expires ${x.expiresOn}` : ""} · {Math.ceil(x.size / 1024)} KB</div></td>
              <td>{x.needsAck && (x.ackAt ? <span className="chip ok">Acknowledged {d(x.ackAt)}</span> : self ? <ActionButton url="/api/staff/files" body={{ action: "ack", id: x.id }} label="I've read this" /> : <span className="chip warn">Waiting for them to read it</span>)}</td>
              <td className="r"><span className="row" style={{ gap: 4, justifyContent: "flex-end" }}><Signed s={x.signoff} />{!x.signoff && (!x.needsAck || x.ackAt) && so("document", x.id)}{(hr || (self && !x.signoff)) && <ActionButton url="/api/staff/files" body={{ action: "delete", id: x.id }} label="Remove" ghost confirmText="Remove this document?" />}</span></td>
            </tr>
          ))}</tbody></table>
        )}
        <UploadForm endpoint="/api/staff/files" action="upload" okText="Added" className="stack">
          <input type="hidden" name="staffId" value={f.person.id} />
          <div className="row wrap" style={{ gap: 6 }}>
            <select name="category">{Object.entries(DOC_CATEGORIES).filter(([, c]) => hr || c.staffMayUpload).map(([k, c]) => <option key={k} value={k}>{c.name}</option>)}</select>
            <input name="title" placeholder="Title, e.g. First aid certificate" required style={{ flex: 1, minWidth: 180 }} />
            <label className="small">Expires <input type="date" name="expiresOn" /></label>
          </div>
          <div className="row wrap" style={{ gap: 6 }}>
            <input type="file" name="file" accept="application/pdf,image/jpeg,image/png,image/webp" required />
            {hr && <label className="toggle small"><input type="checkbox" name="needsAck" /> Ask them to read and acknowledge it</label>}
            <button className="btn sm">Upload</button>
          </div>
          <span className="muted small">PDF or photo, up to 5 MB. Never upload passports, ID cards, permits or PPS numbers: right to work is recorded in HR as its type and expiry.</span>
        </UploadForm>
      </section>

      <section className="panel stack">
        <h3>Training</h3>
        <table><tbody>
          {f.courses.map((c) => <tr key={c.key}><td>{c.name}{c.passedOn && <div className="muted small">passed {c.passedOn}</div>}</td><td><span className={`chip ${c.status === "valid" ? "ok" : c.status === "missing" ? "" : "warn"}`}>{c.status === "valid" ? "Done" : c.status === "missing" ? "Not done" : c.status === "expiring" ? "Renew soon" : "Expired"}</span></td><td className="r"><Signed s={c.signoff} />{!c.signoff && c.status !== "missing" && so("course", c.key)}</td></tr>)}
          {f.certificates.map((c) => <tr key={c.id}><td>{c.name}<div className="muted small">passed {c.passedOn}{c.expiresOn ? ` · expires ${c.expiresOn}` : ""}</div></td><td /><td className="r"><Signed s={c.signoff} />{!c.signoff && so("course", c.id)}</td></tr>)}
        </tbody></table>
      </section>

      {f.sops.length > 0 && (
        <section className="panel stack">
          <h3>SOPs</h3>
          <table><tbody>{f.sops.map((x) => <tr key={x.id}><td>{x.title} <span className="muted small">v{x.version}</span></td><td><span className={`chip ${x.read ? "ok" : "warn"}`}>{x.read ? "Read" : "Not read"}</span></td><td className="r"><Signed s={x.signoff} />{!x.signoff && x.read && so("sop", x.ref)}</td></tr>)}</tbody></table>
        </section>
      )}

      <section className="panel stack">
        <h3>Next two weeks</h3>
        {f.shifts.length === 0 ? <div className="empty">No published shifts.</div> : <table><tbody>{f.shifts.map((s) => <tr key={s.id}><td>{new Date(s.startsAt).toLocaleDateString("en-IE", { timeZone: tz, weekday: "short", day: "numeric", month: "short" })}</td><td className="num">{new Date(s.startsAt).toLocaleTimeString("en-IE", { timeZone: tz, hour: "2-digit", minute: "2-digit" })}–{new Date(s.endsAt).toLocaleTimeString("en-IE", { timeZone: tz, hour: "2-digit", minute: "2-digit" })}</td><td className="small">{s.role}</td></tr>)}</tbody></table>}
      </section>
    </div>
  );
}
