import { COMPLAINT_CATEGORIES, COMPLAINT_SOURCES, COMPLAINT_STATUS, GESTURES, type ComplaintCategory, type ComplaintSource, type ComplaintStatus } from "@round/core";
import { ActionButton } from "./ActionButton";
import { ActionForm } from "./ActionForm";

type Row = { c: { id: string; source: string; category: string; severity: string; summary: string; detail: string; guestName: string; contact: string; status: string; createdAt: Date; firstResponseAt: Date | null; resolution: string; gesture: string; gestureCents: number; rootCause: string; resolvedAt: Date | null }; owner: string | null; orderNumber: number | null };

/** One complaint: what, who, how long it's been, and the next step (take it on, or close it with what was done). */
export function ComplaintCard({ r }: { r: Row }) {
  const c = r.c, hrs = Math.round((Date.now() - c.createdAt.getTime()) / 3_600_000);
  return (
    <article className="card stack" style={{ padding: 12, gap: 4, borderLeft: c.severity === "high" && c.status !== "resolved" ? "4px solid #b42318" : undefined }}>
      <div className="row"><b>{c.summary}</b><span className="muted small">{hrs < 1 ? "just now" : hrs < 48 ? `${hrs} h ago` : `${Math.round(hrs / 24)} days ago`}</span></div>
      <span className="muted small">{[COMPLAINT_CATEGORIES[c.category as ComplaintCategory] ?? c.category, COMPLAINT_SOURCES[c.source as ComplaintSource], c.guestName, c.contact, r.orderNumber ? `order #${r.orderNumber}` : null, r.owner ? `with ${r.owner}` : null].filter(Boolean).join(" · ")}</span>
      {c.detail && c.detail !== c.summary && <span className="small" style={{ whiteSpace: "pre-wrap" }}>{c.detail}</span>}
      {c.status === "resolved" ? (
        <span className="small">✓ {c.resolution}{c.gesture !== "none" ? ` · ${GESTURES[c.gesture as keyof typeof GESTURES]}${c.gestureCents ? ` €${(c.gestureCents / 100).toFixed(2)}` : ""}` : ""}{c.rootCause ? ` · cause: ${c.rootCause}` : ""}</span>
      ) : (
        <div className="row wrap" style={{ gap: 6, justifyContent: "flex-start" }}>
          <span className={`chip ${c.severity === "high" ? "bad" : "warn"}`}>{c.severity === "high" ? "Urgent" : COMPLAINT_STATUS[c.status as ComplaintStatus]}</span>
          {c.status === "open" && <ActionButton url="/api/staff/guests" body={{ action: "complaint", id: c.id, ownerId: "me" }} label="I'll handle it" ghost />}
          <details><summary className="small">Resolve</summary>
            <ActionForm endpoint="/api/staff/guests" action="complaint" className="stack" okText="Resolved">
              <input type="hidden" name="id" value={c.id} /><input type="hidden" name="status" value="resolved" />
              <input name="resolution" placeholder="What was done (e.g. apologised, remade the dish)" required />
              <div className="row" style={{ gap: 4 }}><select name="gesture">{Object.entries(GESTURES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select><input name="amount" inputMode="decimal" placeholder="€ (refund/voucher)" style={{ width: 120 }} /></div>
              <input name="rootCause" placeholder="Root cause, so it doesn't happen again (optional)" />
              <span className="muted small">Refunds go through the order&apos;s refund so the money goes back properly. No free drinks or drink discounts as a gesture (Irish law): offer food, a refund or a voucher.</span>
              <button className="btn sm">Close the case</button>
            </ActionForm>
          </details>
        </div>
      )}
    </article>
  );
}
