/** Sales pipeline: stages, automatic progression and lead scoring. */

export const STAGES = [
  { id: "new", label: "New enquiry", hint: "Not contacted yet" },
  { id: "contacted", label: "Contacted", hint: "Replied, waiting on customer" },
  { id: "booked", label: "Visit booked", hint: "Consultation, survey or call booked" },
  { id: "visited", label: "Visited", hint: "Seen in showroom or surveyed" },
  { id: "quoted", label: "Quote sent", hint: "Waiting for a decision" },
  { id: "won", label: "Won", hint: "Ordered or paid" },
  { id: "lost", label: "Lost", hint: "Not going ahead" },
] as const;

export type StageId = (typeof STAGES)[number]["id"];
export const isStage = (s: string): s is StageId => STAGES.some((x) => x.id === s);
const rank = (s: StageId) => STAGES.findIndex((x) => x.id === s);

/**
 * Automatic moves only ever go forward (a booking never drags a quoted lead
 * back to "booked"), and never out of won/lost. Staff can move leads anywhere.
 */
export function advance(current: StageId, to: StageId): StageId {
  if (current === "won" || current === "lost") return to === "won" ? "won" : current;
  return rank(to) > rank(current) ? to : current;
}

export type ScoreInput = {
  priority?: "high" | "normal" | "low";
  hasBooking?: boolean;
  bookingType?: string;
  project?: string;
  paidCents?: number;
};

/** 0–100. Higher means contact sooner. */
export function scoreLead(i: ScoreInput): number {
  let s = 30;
  if (i.priority === "high") s += 25;
  if (i.priority === "low") s -= 15;
  if (i.hasBooking) s += 20;
  if (i.bookingType === "survey") s += 15;
  if (i.project === "stove" || i.project === "fireplace" || i.project === "replace") s += 10;
  if (i.project === "service") s -= 5;
  if (i.paidCents) s += 20;
  return Math.max(0, Math.min(100, s));
}

export const scoreBand = (score: number) => (score >= 70 ? "hot" : score >= 45 ? "warm" : "cool");
