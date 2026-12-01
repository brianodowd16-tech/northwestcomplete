"use client";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { toast } from "./Toasts";

/**
 * The daily spin. The prize comes from the server first; the reels then spin and stop left to right on it
 * (no fake near-misses). With reduced motion on, the result just appears.
 */
export function DailySpin({ slug, symbols, available, last }: { slug: string; symbols: string[]; available: boolean; last: { points: number } | null }) {
  const router = useRouter();
  const [reels, setReels] = useState(["🍀", "🎵", "⭐"]);
  const [state, setState] = useState<"ready" | "spinning" | "won" | "done">(available ? "ready" : "done");
  const [won, setWon] = useState<number | null>(null);
  const timers = useRef<ReturnType<typeof setInterval>[]>([]);
  useEffect(() => () => timers.current.forEach(clearInterval), []);

  if (state === "done" && !won) return last ? <div className="muted small" style={{ textAlign: "center" }}>Today&apos;s spin: +{last.points} points · next spin tomorrow</div> : null;

  async function go() {
    setState("spinning");
    const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const running = [true, true, true];
    if (!still) timers.current = [0, 1, 2].map((i) => setInterval(() => setReels((r) => r.map((s, k) => (k === i && running[k] ? symbols[Math.floor(Math.random() * symbols.length)] : s))), 70));
    let res: { points: number; reels: string[] };
    try {
      const r = await fetch(`/api/v/${slug}/spin`, { method: "POST" });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error ?? "Couldn't spin");
      res = d;
    } catch (e) {
      timers.current.forEach(clearInterval);
      toast((e as Error).message, { kind: "err" });
      setState("done");
      return;
    }
    const stop = (i: number) => { running[i] = false; clearInterval(timers.current[i]); setReels((r) => r.map((s, k) => (k === i ? res.reels[i] : s))); };
    if (still) [0, 1, 2].forEach(stop);
    else await [0, 1, 2].reduce((p, i) => p.then(() => new Promise<void>((ok) => setTimeout(() => { stop(i); ok(); }, i === 0 ? 900 : 450))), Promise.resolve());
    setWon(res.points);
    setState("won");
    router.refresh();
  }

  return (
    <section className="card stack" style={{ gap: 10, textAlign: "center", alignItems: "center" }}>
      <span className="label">Your daily spin</span>
      <div className="row" style={{ gap: 8, justifyContent: "center" }} aria-live="polite" aria-label={state === "won" ? `You won ${won} points` : "Slot reels"}>
        {reels.map((s, i) => <span key={i} style={{ fontSize: 40, width: 64, height: 64, display: "grid", placeItems: "center", borderRadius: 14, background: "var(--sunk)", border: "1px solid var(--line)" }}>{s}</span>)}
      </div>
      {state === "won" ? (
        <b style={{ fontSize: 20 }}>+{won} points! 🎉 <span className="muted small" style={{ fontWeight: 400 }}>Next spin tomorrow</span></b>
      ) : (
        <button className="btn" onClick={go} disabled={state !== "ready"}>{state === "spinning" ? "Spinning…" : "Spin for free points"}</button>
      )}
      <span className="muted" style={{ fontSize: 11 }}>One free spin a day. Every spin wins 5 to 100 points. Free to play: no purchase needed. Points don&apos;t apply to alcohol.</span>
    </section>
  );
}
