/**
 * Hotel operations (the Flexkeeping and Oracle Opera features a small hotel needs): room status,
 * today's arrivals and departures, housekeeping tasks planned and balanced across the team, inspection,
 * guest requests and lost property. Plus the live floor plan for tables (as in Simphony or Access EPOS).
 */
export class RoomsError extends Error {}

export const HK_STATUS = { dirty: "Dirty", cleaning: "Being cleaned", clean: "Clean", inspected: "Inspected", out_of_order: "Out of order" } as const;
export type HkStatus = keyof typeof HK_STATUS;
export type TaskKind = "departure" | "stayover" | "clean" | "inspect";
export const TASK_NAMES: Record<TaskKind, string> = { departure: "Departure clean", stayover: "Stayover service", clean: "Clean", inspect: "Inspect" };

export interface RoomFacts { id: string; name: string; area: string; credits: number; status: HkStatus; occupied: boolean }
export interface DayFacts { arriving: boolean; departing: boolean; stayingOver: boolean }

/** What a room needs today, if anything. Departures before an arrival come first. */
export function roomTask(r: RoomFacts, d: DayFacts): { kind: TaskKind; credits: number; priority: number } | null {
  if (r.status === "out_of_order") return null;
  if (d.departing) return { kind: "departure", credits: r.credits, priority: d.arriving ? 0 : 1 };
  if (d.stayingOver && r.status !== "clean" && r.status !== "inspected") return { kind: "stayover", credits: Math.ceil(r.credits / 2), priority: 3 };
  if (r.status === "dirty" || r.status === "cleaning") return { kind: "clean", credits: r.credits, priority: d.arriving ? 0 : 2 };
  if (d.arriving && r.status === "clean") return { kind: "inspect", credits: 1, priority: 0 };
  return null;
}

/**
 * Shares today's tasks across the housekeepers on shift: most urgent first, each to whoever has the
 * least work so far (by credits), keeping a housekeeper in the same area where it's a tie.
 */
export function autoAssign<T extends { roomId: string; area: string; credits: number; priority: number }>(tasks: T[], housekeepers: string[]) {
  if (!housekeepers.length) throw new RoomsError("Nobody to assign: add housekeepers to today's rota or pick them");
  const load = new Map(housekeepers.map((h) => [h, 0]));
  const areas = new Map<string, Set<string>>(housekeepers.map((h) => [h, new Set()]));
  const out: (T & { assignedTo: string })[] = [];
  for (const t of [...tasks].sort((a, b) => a.priority - b.priority || a.area.localeCompare(b.area) || b.credits - a.credits)) {
    const min = Math.min(...load.values());
    const candidates = housekeepers.filter((h) => load.get(h)! - min <= 2);
    const pick = candidates.find((h) => areas.get(h)!.has(t.area)) ?? candidates.sort((a, b) => load.get(a)! - load.get(b)!)[0];
    load.set(pick, load.get(pick)! + t.credits);
    areas.get(pick)!.add(t.area);
    out.push({ ...t, assignedTo: pick });
  }
  return { tasks: out, load: Object.fromEntries(load) };
}

/** Room status moves: start → cleaning, finish → clean, inspection pass → inspected, fail → dirty again. */
export function nextRoomStatus(cur: HkStatus, action: "start" | "finish" | "pass" | "fail" | "checkout" | "ooo" | "back"): HkStatus {
  switch (action) {
    case "start": if (cur === "out_of_order") throw new RoomsError("The room is out of order"); return "cleaning";
    case "finish": if (cur !== "cleaning" && cur !== "dirty") throw new RoomsError("Start cleaning first"); return "clean";
    case "pass": if (cur !== "clean") throw new RoomsError("Only a clean room can be inspected"); return "inspected";
    case "fail": if (cur !== "clean" && cur !== "inspected") throw new RoomsError("Only a clean room can be inspected"); return "dirty";
    case "checkout": return cur === "out_of_order" ? cur : "dirty";
    case "ooo": return "out_of_order";
    case "back": if (cur !== "out_of_order") throw new RoomsError("The room isn't out of order"); return "dirty";
  }
}

/** Checking in to a room that isn't ready is allowed (early arrivals happen) but flagged. */
export function checkInWarning(status: HkStatus) {
  return status === "inspected" ? null : status === "clean" ? "The room is clean but not inspected yet" : status === "out_of_order" ? "The room is out of order" : "The room isn't clean yet";
}

export const REQUEST_TYPES = { towels: "Towels", toiletries: "Toiletries", bedding: "Extra bed, cot or bedding", housekeeping: "Housekeeping", maintenance: "Something's broken", other: "Other" } as const;
export type RequestType = keyof typeof REQUEST_TYPES;
/** Guest requests should be done within this time; older open ones are flagged. */
export const REQUEST_SLA_MIN = 30;

/** Lost property is kept for 90 days, then can be disposed of (or given to charity). */
export const LOST_KEEP_DAYS = 90;
/** Guest names on stays are cleared this long after check-out (GDPR); the stay itself is kept. */
export const STAY_NAME_DAYS = 90;

// ---------------------------------------------------------------- floor plan

export type TableState = "free" | "seated" | "ordered" | "food_ready" | "waiting";
export const TABLE_STATES: Record<TableState, string> = { free: "Free", seated: "Seated", ordered: "Ordered", food_ready: "Food ready", waiting: "Waiting long" };

/**
 * A table's state from what's already in the system: an open tab means seated; an order in the last
 * two hours means ordered; a ready kitchen docket means food ready; an order over 25 minutes without its
 * food out means waiting long.
 */
export function tableState(t: { openTab: boolean; lastOrderAt: Date | null; kitchen: "new" | "in_progress" | "ready" | "done" | null }, now = new Date()): TableState {
  if (t.kitchen === "ready") return "food_ready";
  const age = t.lastOrderAt ? (now.getTime() - t.lastOrderAt.getTime()) / 60_000 : null;
  if (age != null && age < 120) {
    if ((t.kitchen === "new" || t.kitchen === "in_progress") && age > 25) return "waiting";
    return "ordered";
  }
  return t.openTab ? "seated" : "free";
}

// ---------------------------------------------------------------- PMS and spa together

/**
 * Whether a spa booking (full name from Trybe) is for a hotel stay (as the PMS shows it, e.g. "M. Murphy"
 * or "Murphy"): same surname, and the same first initial when both have one.
 */
export function sameGuest(stayName: string, bookingName: string) {
  const parts = (s: string) => s.toLowerCase().replace(/[^\p{L}\s'-]/gu, " ").split(/\s+/).filter(Boolean);
  const a = parts(stayName), b = parts(bookingName);
  if (!a.length || !b.length || a[a.length - 1] !== b[b.length - 1]) return false;
  return a.length < 2 || b.length < 2 || a[0][0] === b[0][0];
}

/** Rooms sold each night from a list of stays (arrival inclusive, departure exclusive). */
export function nightlyOccupancy(stays: { arrival: string; departure: string }[], from: string, nights: number) {
  const day = (n: number) => new Date(Date.parse(from + "T12:00:00Z") + n * 86_400_000).toISOString().slice(0, 10);
  return Array.from({ length: nights }, (_, i) => { const d = day(i); return { date: d, rooms: stays.filter((s) => s.arrival <= d && s.departure > d).length }; });
}
