"use client";
import type { Course as CourseData, CourseKey } from "@round/core";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "./Toasts";

/** A short course: swipe through the cards, then the quiz. 80% passes; a fail shows which questions to revisit. */
export function Course({ course, c, onClose }: { course: CourseKey; c: CourseData; onClose: () => void }) {
  const router = useRouter();
  const [step, setStep] = useState(0);
  const [answers, setAnswers] = useState<number[]>(c.quiz.map(() => -1));
  const [wrong, setWrong] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);
  const quiz = step >= c.lessons.length;
  async function submit() {
    if (answers.includes(-1)) return toast("Answer every question", { kind: "err" });
    setBusy(true);
    const r = await fetch("/api/staff/safety", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "course", course, answers }) });
    const d = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) return toast(d.error ?? "Couldn't save", { kind: "err" });
    toast(d.message, { kind: d.passed ? "ok" : "err" });
    if (d.passed) { router.refresh(); onClose(); } else setWrong(d.wrong ?? []);
  }
  return (
    <section className="panel stack">
      <div className="row"><h3>{c.name}</h3><button className="btn ghost sm" onClick={onClose}>Close</button></div>
      {!quiz ? (
        <>
          <span className="muted small">{step + 1} of {c.lessons.length}</span>
          <p style={{ fontSize: 18, lineHeight: 1.45, margin: 0 }}>{c.lessons[step]}</p>
          <div className="row">
            <button className="btn ghost" disabled={step === 0} onClick={() => setStep(step - 1)}>Back</button>
            <button className="btn" onClick={() => setStep(step + 1)}>{step === c.lessons.length - 1 ? "Take the quiz" : "Next"}</button>
          </div>
        </>
      ) : (
        <>
          {c.quiz.map((q, i) => (
            <fieldset key={i} className="stack" style={{ gap: 4, border: 0, padding: 0, margin: 0 }}>
              <b style={{ color: wrong.includes(i) ? "var(--bad, #b42318)" : undefined }}>{i + 1}. {q.q}</b>
              {q.options.map((o, j) => (
                <label key={j} className="toggle small"><input type="radio" name={`q${i}`} checked={answers[i] === j} onChange={() => setAnswers(answers.map((a, k) => (k === i ? j : a)))} /> {o}</label>
              ))}
            </fieldset>
          ))}
          {wrong.length > 0 && <div className="notice">Have another look at the questions in red, then try again. <button className="btn ghost sm" onClick={() => { setStep(0); setWrong([]); }}>Re-read the lesson</button></div>}
          <button className="btn" disabled={busy} onClick={submit}>{busy ? "Checking…" : "Finish"}</button>
        </>
      )}
    </section>
  );
}

/** The staff member's own courses, with a button to take or retake each. */
export function MyCourses({ rows }: { rows: { course: CourseKey; c: CourseData; status: string; expiresOn?: string | null }[] }) {
  const [open, setOpen] = useState<CourseKey | null>(null);
  const cur = rows.find((r) => r.course === open);
  if (cur) return <Course course={cur.course} c={cur.c} onClose={() => setOpen(null)} />;
  const label: Record<string, string> = { valid: "Done", expiring: "Renew soon", expired: "Expired", missing: "To do" };
  return (
    <div className="stack" style={{ gap: 8 }}>
      {rows.map((r) => (
        <div key={r.course} className="row card" style={{ padding: 12 }}>
          <div><b>{r.c.name}</b><div className="muted small">{r.c.minutes} min{r.expiresOn ? ` · valid until ${r.expiresOn}` : ""}</div></div>
          <div className="row" style={{ gap: 8 }}>
            <span className={`chip ${r.status === "valid" ? "ok" : "warn"}`}>{label[r.status]}</span>
            <button className={`btn sm ${r.status === "valid" ? "ghost" : ""}`} onClick={() => setOpen(r.course)}>{r.status === "missing" ? "Start" : "Retake"}</button>
          </div>
        </div>
      ))}
    </div>
  );
}
