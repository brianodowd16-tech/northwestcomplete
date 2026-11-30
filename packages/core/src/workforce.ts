/**
 * Workforce (the Bizimply features a venue needs): clock-ins against the rota (late, no-show, left early,
 * unrostered), statutory breaks, timesheet approval, open shifts and swaps, and labour cost against sales.
 */
export class WorkforceError extends Error {}

/** Minutes late (or early out) before it counts. */
export const GRACE_MIN = 5;

export interface Rostered { id: string; staffId: string; startsAt: Date; endsAt: Date }
export interface Worked { id: string; staffId: string; clockIn: Date; clockOut: Date | null; breakMinutes: number }

export type AttendanceStatus = "on_time" | "late" | "no_show" | "left_early" | "on_shift" | "not_yet" | "unrostered";
export interface AttendanceRow { status: AttendanceStatus[]; rotaId: string | null; workedId: string | null; staffId: string; lateMin: number; earlyMin: number; overMin: number }

const mins = (a: Date, b: Date) => Math.round((a.getTime() - b.getTime()) / 60_000);

/**
 * Matches each clock-in to a rostered shift for the same person (clocked in from an hour before the start
 * until the end) and says what happened. Clock-ins with no shift are "unrostered".
 */
export function attendance(rota: Rostered[], worked: Worked[], now: Date): AttendanceRow[] {
  const used = new Set<string>();
  const rows: AttendanceRow[] = [];
  for (const r of [...rota].sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime())) {
    const w = worked.find((x) => !used.has(x.id) && x.staffId === r.staffId && x.clockIn.getTime() >= r.startsAt.getTime() - 3_600_000 && x.clockIn < r.endsAt);
    if (!w) {
      rows.push({ status: [now > new Date(r.startsAt.getTime() + GRACE_MIN * 60_000) ? "no_show" : "not_yet"], rotaId: r.id, workedId: null, staffId: r.staffId, lateMin: 0, earlyMin: 0, overMin: 0 });
      continue;
    }
    used.add(w.id);
    const late = Math.max(0, mins(w.clockIn, r.startsAt));
    const early = w.clockOut ? Math.max(0, mins(r.endsAt, w.clockOut)) : 0;
    const over = w.clockOut ? Math.max(0, mins(w.clockOut, r.endsAt)) : 0;
    const status: AttendanceStatus[] = [];
    if (late > GRACE_MIN) status.push("late");
    if (early > GRACE_MIN) status.push("left_early");
    if (!w.clockOut) status.push("on_shift");
    if (!status.length) status.push("on_time");
    rows.push({ status, rotaId: r.id, workedId: w.id, staffId: r.staffId, lateMin: late > GRACE_MIN ? late : 0, earlyMin: early > GRACE_MIN ? early : 0, overMin: over > 15 ? over : 0 });
  }
  for (const w of worked) if (!used.has(w.id)) rows.push({ status: ["unrostered"], rotaId: null, workedId: w.id, staffId: w.staffId, lateMin: 0, earlyMin: 0, overMin: 0 });
  return rows;
}

/**
 * Organisation of Working Time Act 1997, s.12: 15 minutes after 4½ hours' work, 30 minutes after 6
 * (which may include the 15). Returns the break needed for a shift and whether it was taken.
 */
export function breakNeeded(workedMinutes: number) {
  return workedMinutes > 360 ? 30 : workedMinutes > 270 ? 15 : 0;
}
export function breakOk(clockIn: Date, clockOut: Date | null, breakMinutes: number, now = new Date()) {
  const total = mins(clockOut ?? now, clockIn);
  const need = breakNeeded(total - breakMinutes);
  return { need, taken: breakMinutes, ok: breakMinutes >= need };
}

/** Paid minutes: on the clock less unpaid breaks. */
export const paidMinutes = (clockIn: Date, clockOut: Date | null, breakMinutes: number, now = new Date()) => Math.max(0, mins(clockOut ?? now, clockIn) - breakMinutes);

/** Labour as a share of net sales (ex VAT, ex tips), to one decimal. Null when there are no sales. */
export function labourPct(labourCents: number, netSalesCents: number) {
  return netSalesCents > 0 ? Math.round((labourCents / netSalesCents) * 1000) / 10 : null;
}

/** Whether someone can take a shift: not already working then, and not marked unavailable that day. */
export function canTake(shift: { startsAt: Date; endsAt: Date; date: string }, mine: { startsAt: Date; endsAt: Date }[], unavailableDates: string[]) {
  if (unavailableDates.includes(shift.date)) return { ok: false, reason: "You're marked unavailable that day" };
  if (mine.some((m) => m.startsAt < shift.endsAt && m.endsAt > shift.startsAt)) return { ok: false, reason: "You're already working then" };
  return { ok: true, reason: "" };
}

/** A manager's edit to a timesheet needs a reason, and can't end before it starts or run over 16 hours. */
export function checkAdjust(clockIn: Date, clockOut: Date, breakMinutes: number, reason: string) {
  if (!reason.trim()) throw new WorkforceError("Say why you're changing it (kept with the timesheet)");
  const m = mins(clockOut, clockIn);
  if (m <= 0) throw new WorkforceError("Clock-out must be after clock-in");
  if (m > 16 * 60) throw new WorkforceError("That's over 16 hours: check the times");
  if (breakMinutes < 0 || breakMinutes >= m) throw new WorkforceError("Check the break minutes");
}

export const STATUS_NAMES: Record<AttendanceStatus, string> = { on_time: "On time", late: "Late", no_show: "No-show", left_early: "Left early", on_shift: "On shift", not_yet: "Not started", unrostered: "Not on the rota" };
