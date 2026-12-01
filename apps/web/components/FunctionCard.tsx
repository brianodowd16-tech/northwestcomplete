import { FUNCTION_KINDS, type FunctionKind } from "@round/core";
import type { functions } from "@round/db/files";
import { ActionButton } from "./ActionButton";

type Fn = Awaited<ReturnType<typeof functions>>[number];

/** A wedding or corporate function sheet: when, how many, the running order, dietary needs and the attached sheet. */
export function FunctionCard({ f, tz, manager, editHref }: { f: Fn; tz: string; manager: boolean; editHref?: string }) {
  const when = `${f.startsAt.toLocaleDateString("en-IE", { timeZone: tz, weekday: "long", day: "numeric", month: "long" })} · ${f.startsAt.toLocaleTimeString("en-IE", { timeZone: tz, hour: "2-digit", minute: "2-digit" })}–${f.endsAt.toLocaleTimeString("en-IE", { timeZone: tz, hour: "2-digit", minute: "2-digit" })}`;
  const read = f.sharedWith.filter((s) => s.read).length;
  return (
    <article className="card stack" style={{ padding: 14, gap: 6, borderLeft: !manager && !f.read && !f.cancelled ? "4px solid var(--warn)" : undefined, opacity: f.cancelled ? 0.6 : 1 }}>
      <div className="row"><b>{f.title}</b><span className="chip">{FUNCTION_KINDS[f.kind as FunctionKind]}{f.cancelled ? " · cancelled" : ""}</span></div>
      <span className="small">{when}{f.guests ? ` · ${f.guests} guests` : ""}{f.location ? ` · ${f.location}` : ""}{f.client ? ` · ${f.client}` : ""}</span>
      {f.details && <div className="small" style={{ whiteSpace: "pre-wrap", lineHeight: 1.5 }}>{f.details}</div>}
      {f.dietary && <div className="notice small" style={{ whiteSpace: "pre-wrap" }}><b>Dietary and allergies:</b> {f.dietary}</div>}
      <div className="row wrap" style={{ gap: 6, justifyContent: "flex-start" }}>
        {f.fileName && <a className="btn sm ghost" href={`/api/staff/files/function/${f.id}`} target="_blank">📄 {f.fileName}</a>}
        {!manager && !f.cancelled && (f.read ? <span className="chip ok">Read</span> : <ActionButton url="/api/staff/files" body={{ action: "function-read", id: f.id }} label="I've read the sheet" />)}
        {manager && <span className="muted small">Shared with {f.sharedWith.length ? f.sharedWith.map((s) => `${s.name.split(" ")[0]}${s.read ? " ✓" : ""}`).join(", ") : "nobody yet: publish the rota for that day"} · {read} of {f.sharedWith.length} read (v{f.version})</span>}
        {manager && editHref && !f.cancelled && <a className="btn sm ghost" href={editHref}>Edit</a>}
        {manager && !f.cancelled && <ActionButton url="/api/staff/files" body={{ action: "function-cancel", id: f.id }} label="Cancel" ghost confirmText="Mark this function cancelled?" />}
      </div>
    </article>
  );
}
