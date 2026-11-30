"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "./Toasts";

async function post(url: string, body: Record<string, unknown>) {
  const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(d.error ?? "Something went wrong"), { data: d });
  return d;
}

/** Private feedback: stars, how likely to recommend (0–10), a comment. Separate from the Google review prompt. */
export function FeedbackForm({ slug, orderId, anonymous = false }: { slug: string; orderId?: string; anonymous?: boolean }) {
  const [rating, setRating] = useState(0);
  const [npsv, setNps] = useState<number | null>(null);
  const [comment, setComment] = useState("");
  const [contact, setContact] = useState("");
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  if (done) return <div className="notice">Thank you: the team reads every one.</div>;
  return (
    <div className="card stack" style={{ gap: 8 }}>
      <b>How did we do?</b>
      <div className="row" style={{ gap: 4, justifyContent: "flex-start" }} role="radiogroup" aria-label="Rating">
        {[1, 2, 3, 4, 5].map((n) => <button key={n} type="button" aria-label={`${n} star${n > 1 ? "s" : ""}`} aria-pressed={rating === n} onClick={() => setRating(n)} style={{ fontSize: 28, background: "none", border: 0, cursor: "pointer", color: n <= rating ? "#d4a017" : "var(--line)" }}>★</button>)}
      </div>
      {rating > 0 && (
        <>
          <span className="small">How likely are you to recommend us to a friend? (0–10)</span>
          <div className="row wrap" style={{ gap: 3, justifyContent: "flex-start" }}>{Array.from({ length: 11 }, (_, i) => <button key={i} type="button" className={`btn sm ${npsv === i ? "" : "ghost"}`} style={{ minWidth: 34, padding: "4px 0" }} onClick={() => setNps(i)}>{i}</button>)}</div>
          <textarea rows={2} value={comment} onChange={(e) => setComment(e.target.value)} placeholder={rating <= 3 ? "What should we fix?" : "Anything we should keep doing?"} maxLength={2000} />
          {anonymous && rating <= 3 && <input value={contact} onChange={(e) => setContact(e.target.value)} placeholder="Phone or email if you'd like us to get back to you (optional)" maxLength={120} />}
          <button className="btn" disabled={busy} onClick={async () => {
            setBusy(true);
            try { await post(`/api/v/${slug}/feedback`, { rating, nps: npsv, comment, contact, orderId }); setDone(true); } catch (e) { toast((e as Error).message, { kind: "err" }); } finally { setBusy(false); }
          }}>Send</button>
        </>
      )}
    </div>
  );
}

/** An SOP: the steps, then (if it has one) a short quiz; passing marks this version read. */
export function SopReader({ id, title, body, quiz, read, version }: { id: string; title: string; body: string; quiz: { q: string; options: string[] }[]; read: boolean; version: number }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [answers, setAnswers] = useState<number[]>(quiz.map(() => -1));
  const [wrong, setWrong] = useState<number[]>([]);
  return (
    <article className="card stack" style={{ padding: 12, gap: 6, borderLeft: read ? undefined : "4px solid var(--warn)" }}>
      <div className="row"><b>{title}</b><span className="row" style={{ gap: 6 }}><span className={`chip ${read ? "ok" : "warn"}`}>{read ? "Read" : version > 1 ? "Updated: read again" : "To read"}</span><button className="btn sm ghost" onClick={() => setOpen(!open)}>{open ? "Close" : "Open"}</button></span></div>
      {open && (
        <>
          <div style={{ whiteSpace: "pre-wrap", lineHeight: 1.5 }}>{body}</div>
          {quiz.map((q, i) => (
            <fieldset key={i} className="stack" style={{ gap: 2, border: 0, padding: 0, margin: 0 }}>
              <b className="small" style={{ color: wrong.includes(i) ? "#b42318" : undefined }}>{i + 1}. {q.q}</b>
              {q.options.map((o, j) => <label key={j} className="toggle small"><input type="radio" name={`${id}-q${i}`} checked={answers[i] === j} onChange={() => setAnswers(answers.map((a, k) => (k === i ? j : a)))} /> {o}</label>)}
            </fieldset>
          ))}
          {!read && <button className="btn sm" style={{ alignSelf: "flex-start" }} onClick={async () => {
            if (quiz.length && answers.includes(-1)) return toast("Answer every question", { kind: "err" });
            try { const d = await post("/api/staff/knowhow", { action: "sop-read", id, answers }); toast(d.message, { kind: "ok" }); setOpen(false); router.refresh(); }
            catch (e) { setWrong(((e as { data?: { wrong?: number[] } }).data?.wrong) ?? []); toast((e as Error).message, { kind: "err" }); }
          }}>{quiz.length ? "Finish" : "I've read and understood this"}</button>}
        </>
      )}
    </article>
  );
}

/** Walks through an audit form: yes / no / N/A per item with a note, then the score. */
export function AuditRunner({ templates }: { templates: { id: string; name: string; items: { text: string; weight: number; critical: boolean }[] }[] }) {
  const router = useRouter();
  const [tid, setTid] = useState(templates[0]?.id ?? "");
  const tpl = templates.find((x) => x.id === tid);
  const [answers, setAnswers] = useState<Record<string, ("yes" | "no" | "na")[]>>({});
  const [notes, setNotes] = useState<Record<string, string[]>>({});
  const [summary, setSummary] = useState("");
  if (!tpl) return <div className="empty">No audit forms yet: a manager adds them in the back office.</div>;
  const a = answers[tid] ?? tpl.items.map(() => undefined as unknown as "yes");
  const set = (i: number, v: "yes" | "no" | "na") => setAnswers({ ...answers, [tid]: tpl.items.map((_, k) => (k === i ? v : a[k])) });
  return (
    <div className="stack" style={{ gap: 8 }}>
      <select value={tid} onChange={(e) => setTid(e.target.value)}>{templates.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>
      {tpl.items.map((it, i) => (
        <div key={i} className="stack" style={{ gap: 4, borderBottom: "1px solid var(--line)", paddingBottom: 6 }}>
          <span className="small">{it.critical && <b style={{ color: "#b42318" }}>Critical · </b>}{it.text}</span>
          <div className="row" style={{ gap: 4, justifyContent: "flex-start" }}>
            {(["yes", "no", "na"] as const).map((v) => <button key={v} type="button" className={`btn sm ${a[i] === v ? "" : "ghost"}`} onClick={() => set(i, v)}>{v === "na" ? "N/A" : v === "yes" ? "Yes" : "No"}</button>)}
            {a[i] === "no" && <input placeholder="What's wrong" value={(notes[tid] ?? [])[i] ?? ""} onChange={(e) => { const n = [...(notes[tid] ?? [])]; n[i] = e.target.value; setNotes({ ...notes, [tid]: n }); }} style={{ flex: 1 }} />}
          </div>
        </div>
      ))}
      <input value={summary} onChange={(e) => setSummary(e.target.value)} placeholder="Overall notes (optional)" />
      <button className="btn" onClick={async () => {
        if (a.some((x) => !x)) return toast("Answer every item (N/A if it doesn't apply)", { kind: "err" });
        try { const d = await post("/api/staff/knowhow", { action: "audit-run", templateId: tid, answers: a, notes: notes[tid] ?? [], summary }); toast(d.message, { kind: "ok" }); setAnswers({ ...answers, [tid]: [] }); setSummary(""); router.refresh(); }
        catch (e) { toast((e as Error).message, { kind: "err" }); }
      }}>Submit audit</button>
    </div>
  );
}

/** Reply to a review: optional AI draft (from the rating and text only), edit, then post. */
export function ReviewReply({ id, ai }: { id: string; ai: boolean }) {
  const router = useRouter();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <div className="stack" style={{ gap: 4 }}>
      <textarea rows={3} value={text} onChange={(e) => setText(e.target.value)} placeholder="Your public reply" maxLength={4000} />
      <div className="row" style={{ gap: 6, justifyContent: "flex-start" }}>
        {ai && <button className="btn sm ghost" disabled={busy} onClick={async () => { setBusy(true); try { setText((await post("/api/staff/guests", { action: "review-draft", id })).draft); } catch (e) { toast((e as Error).message, { kind: "err" }); } finally { setBusy(false); } }}>{busy ? "Drafting…" : "✨ Draft a reply"}</button>}
        <button className="btn sm" disabled={!text.trim() || busy} onClick={async () => { setBusy(true); try { toast((await post("/api/staff/guests", { action: "review-reply", id, reply: text })).message, { kind: "ok" }); router.refresh(); } catch (e) { toast((e as Error).message, { kind: "err" }); } finally { setBusy(false); } }}>Post reply</button>
      </div>
    </div>
  );
}
