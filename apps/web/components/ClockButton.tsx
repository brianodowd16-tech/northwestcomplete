"use client";
import { useEffect, useState } from "react";
import { toast } from "./Toasts";

type State = { clockedIn: boolean; since: string | null; onBreak?: boolean };

/** Clock in / out and breaks for the signed-in staff member (timesheets and payroll). */
export function ClockButton() {
  const [state, setState] = useState<State | null>(null);
  useEffect(() => {
    fetch("/api/staff/clock").then((r) => (r.ok ? r.json() : null)).then(setState).catch(() => {});
  }, []);
  if (!state) return null;
  const act = async (action: "in" | "out" | "break") => {
    const res = await fetch("/api/staff/clock", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action }) });
    const d = await res.json();
    if (!res.ok) return toast(d.error, { kind: "err" });
    setState(d);
    toast(action === "break" ? (d.onBreak ? "Enjoy your break" : "Welcome back") : d.clockedIn ? "Clocked in" : "Clocked out. Thanks!", { kind: "ok" });
  };
  return (
    <>
      {state.clockedIn && <button className={`btn sm ${state.onBreak ? "" : "ghost"}`} onClick={() => act("break")}>{state.onBreak ? "End break" : "Break"}</button>}
      <button className={`btn sm ${state.clockedIn ? "ghost" : ""}`} onClick={() => act(state.clockedIn ? "out" : "in")}>
        {state.clockedIn ? `Clock out · ${new Date(state.since!).toLocaleTimeString("en-IE", { hour: "2-digit", minute: "2-digit" })}` : "Clock in"}
      </button>
    </>
  );
}
