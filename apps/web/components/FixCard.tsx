import { FIX_STATUS, PRIORITIES, type FixStatus, type Priority } from "@round/core";
import { ActionButton } from "./ActionButton";
import { ContractorLink, FixDone } from "./Fix";

type Row = { task: { id: string; title: string; note: string; priority: Priority; status: FixStatus; dueOn: string | null; planId: string | null; contractor: string; reporterName: string; externalId?: string | null; createdAt: Date; doneAt: Date | null; doneBy: string; doneNote: string }; location: string | null; assignee: string | null; photos: { id: string; kind: string }[] };
const CHIP: Record<Priority, string> = { urgent: "bad", normal: "warn", low: "" };

/** One task: photo, what and where, priority, who has it, and the next action. */
export function FixCard({ r, today, manager, proof }: { r: Row; today: string; manager?: boolean; proof?: boolean }) {
  const t = r.task, late = t.dueOn && t.dueOn < today && t.status !== "done";
  return (
    <article className="card row" style={{ padding: 10, gap: 10, alignItems: "flex-start", borderLeft: t.priority === "urgent" && t.status !== "done" ? "4px solid #b42318" : undefined }}>
      {r.photos[0] ? (
        <a href={`/api/fix/photo/${r.photos[0].id}`} target="_blank" style={{ flex: "0 0 auto" }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={`/api/fix/photo/${r.photos[0].id}`} alt="" style={{ width: 72, height: 72, objectFit: "cover", borderRadius: 8 }} />
        </a>
      ) : <div style={{ width: 72, height: 72, borderRadius: 8, background: "var(--line)", display: "grid", placeItems: "center", flex: "0 0 auto" }}>{t.planId ? "🗓️" : "🔧"}</div>}
      <div className="stack" style={{ gap: 2, flex: 1, minWidth: 0 }}>
        <b>{t.title}</b>
        <span className="muted small">{[r.location, t.planId ? `due ${t.dueOn}` : null, t.status === "done" ? `done by ${t.doneBy}` : r.assignee ? `with ${r.assignee}` : t.contractor ? `contractor: ${t.contractor}` : null, t.reporterName && !t.planId ? `reported by ${t.reporterName}` : null].filter(Boolean).join(" · ")}</span>
        {t.note && <span className="small">{t.note}</span>}
        {t.doneNote && <span className="small">✓ {t.doneNote}</span>}
        {r.photos.length > 1 && <span className="small">{r.photos.slice(1).map((p) => <a key={p.id} href={`/api/fix/photo/${p.id}`} target="_blank" style={{ marginRight: 8 }}>{p.kind} photo</a>)}</span>}
        <div className="row wrap" style={{ gap: 6, justifyContent: "flex-start", marginTop: 4 }}>
          <span className={`chip ${CHIP[t.priority]}`}>{PRIORITIES[t.priority].name}</span>
          <span className={`chip ${t.status === "done" ? "ok" : ""}`}>{FIX_STATUS[t.status]}</span>
          {late && <span className="chip bad">Overdue</span>}
          {t.externalId && <span className="chip plain">Update in Snapfix</span>}
          {!t.externalId && t.status === "open" && <ActionButton url="/api/staff/fix" body={{ action: "update", id: t.id, status: "doing", assignedTo: "me" }} label="I'll do it" ghost />}
          {!t.externalId && t.status !== "done" && <FixDone endpoint="/api/staff/fix" body={{ action: "done", id: t.id }} proof={proof} />}
          {manager && !t.externalId && t.status !== "done" && <ContractorLink id={t.id} contractor={t.contractor} />}
        </div>
      </div>
    </article>
  );
}
