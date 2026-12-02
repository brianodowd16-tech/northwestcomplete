/**
 * Food safety (HACCP) and staff training: the limits, checklists and courses, and the rules that grade them.
 * Temperatures are whole tenths of a degree C (4.5 °C = 45). Limits follow the FSAI's Safe Catering guidance.
 */
import type { AlertSpec } from "./platform";

export const POINT_KINDS = {
  fridge: { name: "Fridge", max: 50, rule: "5 °C or colder", daily: 2 },
  freezer: { name: "Freezer", max: -180, rule: "-18 °C or colder", daily: 2 },
  cook: { name: "Cooking (core)", min: 750, rule: "75 °C or hotter in the centre", daily: 0 },
  reheat: { name: "Reheating (core)", min: 700, rule: "70 °C or hotter in the centre", daily: 0 },
  hot_hold: { name: "Hot holding", min: 630, rule: "63 °C or hotter", daily: 0 },
  cooling: { name: "Cooling", max: 50, rule: "5 °C or colder within 2 hours", daily: 0 },
  delivery: { name: "Chilled delivery", max: 80, rule: "8 °C or colder on arrival", daily: 0 },
} as const satisfies Record<string, { name: string; min?: number; max?: number; rule: string; daily: number }>;
export type PointKind = keyof typeof POINT_KINDS;

export class SafetyError extends Error {}

/** Whether a reading is inside the limit for that kind of check. */
export function tempOk(kind: PointKind, tenths: number) {
  const k = POINT_KINDS[kind] as { min?: number; max?: number };
  return (k.min == null || tenths >= k.min) && (k.max == null || tenths <= k.max);
}

/** "4.5" or "4,5" -> 45 tenths; rejects anything not a sensible thermometer reading. */
export function parseTemp(v: string) {
  const n = Number(String(v).trim().replace(",", "."));
  if (!Number.isFinite(n) || n < -40 || n > 120) throw new SafetyError("Enter the reading in °C, e.g. 3.5");
  return Math.round(n * 10);
}

export const fmtTemp = (tenths: number) => `${(tenths / 10).toFixed(1)} °C`;

export const CHECKLISTS = {
  opening: ["Hands-wash basins stocked (soap, paper towels, hot water)", "Fridges and freezers working (temps logged)", "Food in date, labelled and covered", "Raw food stored below ready-to-eat", "Surfaces, boards and probe cleaned and sanitised", "No signs of pests", "Staff fit for work (no sickness or diarrhoea in 48 h)"],
  closing: ["Food covered, labelled and put away", "Out-of-date and opened-too-long food thrown out", "Surfaces, equipment and floors cleaned", "Bins emptied", "Fridges and freezers closed and working (temps logged)", "Cleaning chemicals stored away from food"],
  fire: ["Escape routes and corridors clear (nothing stored in them)", "Fire exits unlocked and open easily from inside", "Fire doors closed, not wedged or propped open", "Fire alarm panel shows normal (no faults)", "Extinguishers and fire blankets in place, pins and seals intact", "Exit signs lit and assembly point clear"],
} as const;
export type ChecklistKind = keyof typeof CHECKLISTS;
export const CHECKLIST_NAMES: Record<ChecklistKind, string> = { opening: "Opening checks", closing: "Closing checks", fire: "Fire safety walk" };

/** A checklist with anything not ticked needs a note of what was done about it. */
export function checkChecklist(kind: ChecklistKind, ticked: string[], action: string | null | undefined) {
  const missed = CHECKLISTS[kind].filter((i) => !ticked.includes(i));
  if (missed.length && !action?.trim()) throw new SafetyError(`Not ticked: ${missed.join("; ")}. Say what you did about it.`);
  return { ok: missed.length === 0, missed };
}

/** What's still due today: each fridge and freezer twice (opening and closing), and every daily checklist. */
export function dueToday(points: { id: string; name: string; kind: PointKind }[], logs: { pointId: string | null; checklist: string | null }[]) {
  const due: { label: string; pointId?: string; checklist?: ChecklistKind; left: number }[] = [];
  for (const c of Object.keys(CHECKLISTS) as ChecklistKind[]) if (!logs.some((l) => l.checklist === c)) due.push({ label: CHECKLIST_NAMES[c], checklist: c, left: 1 });
  for (const p of points) {
    const left = POINT_KINDS[p.kind].daily - logs.filter((l) => l.pointId === p.id).length;
    if (left > 0) due.push({ label: p.name, pointId: p.id, left });
  }
  return due;
}

/** Alerts for managers: yesterday's missed checks and readings out of range with no action. */
export function safetyAlerts(slug: string, yesterday: { missed: string[]; outOfRange: number }, certs: { expired: number; expiring: number }): AlertSpec[] {
  const a: AlertSpec[] = [];
  if (yesterday.missed.length) a.push({ key: "safety:missed", severity: "warn", title: "Food safety checks missed yesterday", detail: yesterday.missed.join(", "), href: `/office/${slug}/safety` });
  if (yesterday.outOfRange) a.push({ key: "safety:range", severity: "warn", title: `${yesterday.outOfRange} temperature reading${yesterday.outOfRange > 1 ? "s" : ""} out of range yesterday`, detail: "Check the corrective actions recorded.", href: `/office/${slug}/safety` });
  if (certs.expired) a.push({ key: "training:expired", severity: "warn", title: `${certs.expired} staff training certificate${certs.expired > 1 ? "s have" : " has"} expired`, detail: "Retake the course or record the renewed certificate.", href: `/office/${slug}/safety` });
  return a;
}

// ---------------------------------------------------------------- training

export interface Course {
  name: string;
  minutes: number;
  /** Months before it must be retaken (null: once). */
  renewMonths: number | null;
  lessons: string[];
  quiz: { q: string; options: string[]; answer: number }[];
}

export const PASS_MARK = 80;

export const COURSES = {
  food_safety: {
    name: "Food safety essentials",
    minutes: 6,
    renewMonths: 24,
    lessons: [
      "Wash your hands with soap and warm water for 20 seconds: before handling food, after raw meat, after the toilet, bins, cleaning or touching your face or phone.",
      "Keep cold food at 5 °C or colder and frozen food at -18 °C or colder. Bacteria grow fastest between 5 °C and 63 °C: the danger zone.",
      "Cook to 75 °C in the centre, reheat to 70 °C, hot-hold at 63 °C or hotter. Check with a clean probe and log it.",
      "Store raw food below ready-to-eat food. Use separate boards and utensils, and clean and sanitise between jobs.",
      "If you've had vomiting or diarrhoea, tell your manager and stay off food handling until 48 hours after it stops.",
      "Out of range? Don't serve it. Fix it (move food, call the engineer, bin it) and write down what you did.",
    ],
    quiz: [
      { q: "What's the warmest a fridge should be?", options: ["8 °C", "5 °C", "10 °C"], answer: 1 },
      { q: "Cooked food must reach what core temperature?", options: ["63 °C", "75 °C", "60 °C"], answer: 1 },
      { q: "Where does raw meat go in the fridge?", options: ["Bottom shelf, below ready-to-eat food", "Top shelf", "Anywhere covered"], answer: 0 },
      { q: "After a stomach bug, when can you handle food again?", options: ["The next day", "48 hours after symptoms stop", "Once you feel fine"], answer: 1 },
      { q: "A fridge reads 9 °C. What do you do?", options: ["Log it and carry on", "Fix it, deal with the food and record what you did", "Wait for the manager"], answer: 1 },
    ],
  },
  allergens: {
    name: "Allergens",
    minutes: 4,
    renewMonths: 24,
    lessons: [
      "There are 14 allergens the law says we must declare: celery, cereals with gluten, crustaceans, eggs, fish, lupin, milk, molluscs, mustard, nuts, peanuts, sesame, soya and sulphites.",
      "Every item on Complete lists its allergens, and guests see them. If a recipe changes, the manager updates the menu first.",
      "When a guest tells you about an allergy, tell the kitchen, check the item's allergens, and never guess. If you're unsure, say so.",
      "Avoid cross-contact: clean surfaces and utensils, use fresh oil where needed, wash your hands before preparing an allergy order.",
      "A reaction can kill. Call 112 or 999 straight away if a guest has trouble breathing, swelling or collapses.",
    ],
    quiz: [
      { q: "How many allergens must be declared by law?", options: ["8", "14", "20"], answer: 1 },
      { q: "A guest asks if a dish has nuts and you don't know. You…", options: ["Say probably not", "Check the item's allergens and ask the kitchen", "Suggest they pick something else"], answer: 1 },
      { q: "Which is one of the 14 allergens?", options: ["Sesame", "Tomato", "Garlic"], answer: 0 },
      { q: "A guest is struggling to breathe after eating. First you…", options: ["Call 112 or 999", "Get them water", "Ask what they ate"], answer: 0 },
    ],
  },
  responsible_serving: {
    name: "Responsible serving of alcohol",
    minutes: 5,
    renewMonths: 36,
    lessons: [
      "It's an offence to sell alcohol to anyone under 18, or to buy it for them. If they look under 25, ask for ID.",
      "Accepted ID: a passport, an EU driving licence or a Garda age card. Look at the photo and date of birth. Complete records that you checked, never the document.",
      "Don't serve anyone who is drunk, and don't let a drunk person stay on the premises. You can be fined personally.",
      "Refuse politely, firmly and early: 'I can't serve you any more tonight.' Offer water or a soft drink and tell your manager.",
      "No loyalty points, credit or discounts on alcohol: Complete blocks these automatically, as the law requires.",
    ],
    quiz: [
      { q: "Someone looks about 20. You…", options: ["Serve them", "Ask for ID", "Serve them a half"], answer: 1 },
      { q: "Which ID is accepted?", options: ["A student card", "A Garda age card", "A photo on their phone"], answer: 1 },
      { q: "A regular is clearly drunk and asks for another. You…", options: ["Serve a small one", "Refuse politely and offer water", "Ask a colleague to serve them"], answer: 1 },
      { q: "Can you give loyalty points on a pint?", options: ["Yes", "Only on weekdays", "No"], answer: 2 },
    ],
  },
  health_safety: {
    name: "Health and safety at work",
    minutes: 6,
    renewMonths: 12,
    lessons: [
      "The Safety, Health and Welfare at Work Act 2005 puts duties on all of us. Your employer keeps a Safety Statement with the risks here and how they're controlled: read it, and follow it.",
      "Your duties: work safely, use the equipment and protective gear provided, don't come to work under the influence of alcohol or drugs, and report anything dangerous straight away (Fix it on Complete, or tell your manager).",
      "Slips and trips are the most common injuries in hospitality: mop spills at once, put out a wet floor sign, keep floors and stairs clear and wear closed, non-slip shoes.",
      "Manual handling: plan the lift, keep the load close, bend your knees not your back, don't twist, and get help or a trolley for kegs, crates and anything heavy. Never lift kegs on your own if you haven't been trained.",
      "Chemicals: only use them as the label and safety data sheet say, never mix them (bleach and acid make toxic gas), keep them in their own labelled containers and wear the gloves or goggles provided.",
      "Knives, hot oil and steam: carry knives point down, never try to catch a falling one, let fryers cool before draining, and open steamers and ovens away from you. Cellar gas (CO2): if the alarm sounds, get out and don't go back in.",
      "Any accident or near miss is recorded, however small. Know where the first aid kit is and who the first aiders are. An injury that keeps someone off work for more than 3 days is reported to the Health and Safety Authority.",
      "You have the right to stop work you believe is seriously dangerous and to raise safety concerns without being penalised.",
    ],
    quiz: [
      { q: "You see a spill on the bar floor. You…", options: ["Tell someone later", "Clean it now and put out a wet floor sign", "Step around it"], answer: 1 },
      { q: "Lifting a full keg, you should…", options: ["Bend your back and lift quickly", "Use a trolley or get help, knees bent, load close", "Roll it down the stairs"], answer: 1 },
      { q: "Can you mix bleach with a descaler to clean faster?", options: ["Yes", "No: mixing chemicals can make toxic gas", "Only outside"], answer: 1 },
      { q: "The cellar gas alarm goes off. You…", options: ["Go in to find the leak", "Get out, keep others out and tell your manager", "Open a keg"], answer: 1 },
      { q: "A near miss where nobody got hurt should be…", options: ["Recorded and reported", "Forgotten", "Only reported if it happens twice"], answer: 0 },
      { q: "Where are the risks in this workplace written down?", options: ["The Safety Statement", "The menu", "Nowhere"], answer: 0 },
    ],
  },
  fire_safety: {
    name: "Fire safety",
    minutes: 6,
    renewMonths: 12,
    lessons: [
      "If you discover a fire: raise the alarm at the nearest break-glass call point, shout \"Fire!\", and call 112 or 999. Don't assume someone else has.",
      "When the alarm sounds, everyone leaves by the nearest safe exit straight to the assembly point. Guide guests out, check toilets and your area on the way if it's safe, close doors behind you, never use a lift and never go back in.",
      "At the assembly point, report to the fire warden so everyone can be accounted for (in hotels, use the in-house list from the front desk). Tell the fire brigade about anyone missing and where they might be.",
      "Only tackle a fire if it's small, you've been trained, the alarm is raised and your exit is behind you. If in doubt, get out.",
      "Extinguishers in Ireland are red with a coloured band: red is water (paper, wood, fabric), cream is foam, black is CO2 (electrical fires), blue is dry powder, yellow is wet chemical (deep fat fryers). Pull the pin, aim at the base, squeeze, sweep.",
      "A fat fryer fire: switch off the heat if it's safe, use the wet chemical extinguisher or a fire blanket. Never use water on burning oil: it explodes.",
      "Prevention: keep escape routes clear and fire exits unlocked while anyone is in the building, never wedge fire doors open, don't overload sockets, report damaged cables, empty bins and keep the extraction canopy clean.",
      "Know your venue: where the exits, call points, extinguishers and assembly point are, and who the fire wardens are. These are on the Checks screen.",
    ],
    quiz: [
      { q: "You discover a fire. First you…", options: ["Try to put it out", "Raise the alarm and call 112 or 999", "Finish serving"], answer: 1 },
      { q: "Which extinguisher for an electrical fire?", options: ["Water (red)", "CO2 (black band)", "Wet chemical (yellow band)"], answer: 1 },
      { q: "A deep fat fryer catches fire. You never…", options: ["Use water on it", "Switch off the heat", "Use a fire blanket"], answer: 0 },
      { q: "During an evacuation you should…", options: ["Use the lift", "Go back for your bag", "Leave by the nearest safe exit and go to the assembly point"], answer: 2 },
      { q: "A fire door is wedged open to air the kitchen. You…", options: ["Leave it, it's hot", "Close it and tell your manager", "Prop the other one open too"], answer: 1 },
      { q: "When must fire exits be unlocked?", options: ["Whenever anyone is in the building", "Only at night", "Only on busy days"], answer: 0 },
    ],
  },
} as const satisfies Record<string, Course>;
export type CourseKey = keyof typeof COURSES;

/** Certificates done elsewhere, recorded with their expiry (no files kept). */
export const EXTERNAL_CERTS = ["HACCP Level 2", "First aid", "Manual handling", "Fire warden", "Cellar and gas safety", "Personal licence / other"] as const;

/** Grades a quiz. Every question must be answered. */
export function scoreQuiz(course: CourseKey, answers: number[]) {
  const quiz = COURSES[course].quiz;
  if (answers.length !== quiz.length || answers.some((a) => !Number.isInteger(a))) throw new SafetyError("Answer every question");
  const right = quiz.filter((q, i) => q.answer === answers[i]).length;
  const score = Math.round((right / quiz.length) * 100);
  return { score, passed: score >= PASS_MARK, wrong: quiz.map((q, i) => (q.answer === answers[i] ? null : i)).filter((i): i is number => i !== null) };
}

/** Adds months to a YYYY-MM-DD date. */
export function addMonths(date: string, months: number) {
  const [y, m, d] = date.split("-").map(Number);
  const last = new Date(Date.UTC(y, m + months, 0)).getUTCDate(); // 31 Jan + 1 month = 28/29 Feb
  return new Date(Date.UTC(y, m - 1 + months, Math.min(d, last))).toISOString().slice(0, 10);
}

export type CertStatus = "valid" | "expiring" | "expired" | "missing";

/** A certificate's status on a date: expiring within 30 days. */
export function certStatus(expiresOn: string | null | undefined, today: string, exists = true): CertStatus {
  if (!exists) return "missing";
  if (!expiresOn) return "valid";
  if (expiresOn < today) return "expired";
  return expiresOn <= addMonths(today, 1) ? "expiring" : "valid";
}

// ---------------------------------------------------------------- safety register (fire and health and safety)

/**
 * The periodic checks a pub, restaurant or hotel keeps in its fire safety register and health and safety
 * file, and how often (days). Service visits follow the Irish standards for alarms (I.S. 3218), emergency
 * lighting (I.S. 3217) and extinguishers (I.S. 291). The daily fire walk is a checklist.
 */
export const REGISTER = {
  alarm_test: { name: "Fire alarm test (a different call point each week)", group: "fire", everyDays: 7 },
  lighting_test: { name: "Emergency lighting flick test", group: "fire", everyDays: 31 },
  extinguisher_check: { name: "Extinguishers and fire blankets checked", group: "fire", everyDays: 31 },
  drill: { name: "Fire drill (evacuation time recorded)", group: "fire", everyDays: 183 },
  alarm_service: { name: "Fire alarm service by a competent person", group: "fire", everyDays: 92 },
  lighting_service: { name: "Emergency lighting service by a competent person", group: "fire", everyDays: 92 },
  extinguisher_service: { name: "Extinguisher service", group: "fire", everyDays: 366 },
  first_aid_kit: { name: "First aid kits checked and restocked", group: "health", everyDays: 31 },
  gas_service: { name: "Gas appliances and cellar gas serviced", group: "health", everyDays: 366 },
  electrical_check: { name: "Portable electrical equipment checked", group: "health", everyDays: 366 },
  safety_statement: { name: "Safety Statement and risk assessments reviewed", group: "health", everyDays: 366 },
} as const;
export type RegisterKind = keyof typeof REGISTER;

/** A register entry: a failed test needs what was done about it; a drill needs its evacuation time. */
export function checkRegister(kind: string, input: { ok: boolean; action?: string | null; seconds?: number | null }) {
  if (!(kind in REGISTER)) throw new SafetyError("Choose which check");
  if (!input.ok && !input.action?.trim()) throw new SafetyError("It didn't pass: say what was done (e.g. engineer called, part replaced)");
  if (kind === "drill" && !(Number(input.seconds) > 0)) throw new SafetyError("Record how long the evacuation took");
  return kind as RegisterKind;
}

/** Each register check with when it was last done and when it's next due. Never done counts as due now. */
export function registerDue(last: Partial<Record<RegisterKind, string>>, today: string) {
  return (Object.keys(REGISTER) as RegisterKind[]).map((k) => {
    const done = last[k] ?? null;
    const dueOn = done ? new Date(Date.parse(done + "T12:00:00Z") + REGISTER[k].everyDays * 86_400_000).toISOString().slice(0, 10) : today;
    return { kind: k, name: REGISTER[k].name, group: REGISTER[k].group, last: done, dueOn, overdue: dueOn < today, dueSoon: dueOn >= today && dueOn <= addDays(today, 7) };
  });
}
const addDays = (d: string, n: number) => new Date(Date.parse(d + "T12:00:00Z") + n * 86_400_000).toISOString().slice(0, 10);

/** What staff do when the alarm sounds, with the venue's own assembly point. */
export function fireAction(assemblyPoint: string) {
  return [
    "Raise the alarm: break the nearest call point and shout \"Fire!\"",
    "Call 112 or 999 and give the venue's address",
    "Get everyone out by the nearest safe exit. Close doors behind you. Never use a lift",
    `Go to the assembly point: ${assemblyPoint.trim() || "ask your manager where it is"}`,
    "Report to the fire warden. Don't go back in until the fire brigade says it's safe",
  ];
}

/** Managers are told once about overdue register checks (fire checks first, they're the legal minimum). */
export function registerAlerts(slug: string, due: ReturnType<typeof registerDue>): AlertSpec[] {
  const late = due.filter((d) => d.overdue && d.last).sort((a, b) => (a.group === b.group ? 0 : a.group === "fire" ? -1 : 1));
  if (!late.length) return [];
  return [{ key: "safety:register", severity: "warn", title: `${late.length} fire or safety check${late.length > 1 ? "s are" : " is"} overdue`, detail: late.map((d) => d.name).slice(0, 4).join(", "), href: `/office/${slug}/safety` }];
}
