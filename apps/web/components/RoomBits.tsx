import { HK_STATUS, REQUEST_TYPES, TASK_NAMES, type HkStatus, type TaskKind } from "@round/core";
import type { board, openRequests } from "@round/db/rooms";
import { ActionButton } from "./ActionButton";
import { ActionForm } from "./ActionForm";

type Room = Awaited<ReturnType<typeof board>>[number];
export const HK_CHIP: Record<HkStatus, string> = { dirty: "crit", cleaning: "warn", clean: "", inspected: "ok", out_of_order: "" };

/** One room on the board: name, today's guest movement, status, and the next step for this person. */
export function RoomCard({ r, manager, me }: { r: Room; manager: boolean; me: string }) {
  const k = r.task, mine = k?.assignedTo === me;
  const day = [r.day.departing && "Departure", r.day.arriving && "Arrival", r.day.stayingOver && "Stayover", r.occupied && !r.day.stayingOver && !r.day.departing && "Occupied"].filter(Boolean).join(" · ");
  return (
    <article className="card stack" style={{ padding: 12, gap: 6, borderLeft: k && k.priority === 0 && k.status !== "inspected" ? "4px solid var(--warn)" : undefined, opacity: r.hkStatus === "out_of_order" ? 0.7 : 1 }}>
      <div className="row"><b>{r.name}</b><span className={`chip ${HK_CHIP[r.hkStatus]}`}>{HK_STATUS[r.hkStatus]}</span></div>
      <span className="muted small">{[r.area, day || "Vacant", k ? `${TASK_NAMES[k.kind as TaskKind]}${k.who ? ` · ${k.who}` : ""}` : null].filter(Boolean).join(" · ")}</span>
      {r.hkStatus === "out_of_order" && r.note && <span className="small">⚠ {r.note}</span>}
      {k?.note && k.status === "todo" && <span className="small">↺ Redo: {k.note}</span>}
      <div className="row wrap" style={{ gap: 6, justifyContent: "flex-start" }}>
        {k && (mine || manager) && k.status === "todo" && k.kind !== "inspect" && <ActionButton url="/api/staff/rooms" body={{ action: "task", id: k.id, do: "start" }} label="Start" />}
        {k && (mine || manager) && (k.status === "cleaning" || (k.kind === "inspect" && k.status === "todo" && !manager)) && <ActionButton url="/api/staff/rooms" body={{ action: "task", id: k.id, do: "finish" }} label="Done" />}
        {manager && k && (k.status === "done" || (k.kind === "inspect" && k.status === "todo")) && r.hkStatus === "clean" && <>
          <ActionButton url="/api/staff/rooms" body={{ action: "task", id: k.id, do: "pass" }} label="Passed inspection" />
          <details><summary className="small">Fail</summary><ActionForm endpoint="/api/staff/rooms" action="task" className="row wrap" okText="Sent back"><input type="hidden" name="id" value={k.id} /><input type="hidden" name="do" value="fail" /><input name="note" placeholder="What needs redoing" required /><button className="btn sm ghost">Send back</button></ActionForm></details>
        </>}
      </div>
    </article>
  );
}

/** Log a guest request (towels, a cot, something broken) against a room. */
export function RequestForm({ rooms }: { rooms: { id: string; name: string }[] }) {
  return (
    <ActionForm endpoint="/api/staff/rooms" action="request" reset className="row wrap" okText="Logged">
      <select name="roomId" required>{rooms.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select>
      <select name="type">{Object.entries(REQUEST_TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
      <input name="note" placeholder="Details (optional)" style={{ flex: 1, minWidth: 140 }} />
      <button className="btn sm">Log request</button>
    </ActionForm>
  );
}

export function RequestList({ list }: { list: Awaited<ReturnType<typeof openRequests>> }) {
  if (!list.length) return <div className="muted small">No open guest requests.</div>;
  return <table><tbody>{list.map((q) => <tr key={q.id}><td><b>{q.room}</b> · {REQUEST_TYPES[q.type as keyof typeof REQUEST_TYPES] ?? q.type}{q.note && <div className="muted small">{q.note}</div>}</td><td><span className={`chip ${q.late ? "crit" : "warn"}`}>{q.minutes} min</span></td><td className="r"><ActionButton url="/api/staff/rooms" body={{ action: "request-done", id: q.id }} label="Done" /></td></tr>)}</tbody></table>;
}
