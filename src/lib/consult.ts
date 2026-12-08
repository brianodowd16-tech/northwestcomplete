// The online consultation: a short set of questions that recommends a package.
// Pure data and functions so the same logic runs on the site and in the preview.

export type Choice = { id: string; label: string };
export type Question =
  | { id: "length"; kind: "length"; prompt: string; help: string }
  | { id: string; kind: "choice"; prompt: string; choices: Choice[] };

export const QUESTIONS: Question[] = [
  { id: "length", kind: "length", prompt: "How long is your yacht?", help: "Overall length in feet, between 20 and 150." },
  {
    id: "use",
    kind: "choice",
    prompt: "How is the yacht used?",
    choices: [
      { id: "occasional", label: "A few times a season" },
      { id: "regular", label: "Most weekends in season" },
      { id: "intensive", label: "Year-round, or chartered" },
    ],
  },
  {
    id: "priority",
    kind: "choice",
    prompt: "What matters most to you?",
    choices: [
      { id: "reliability", label: "Reliable engines and safe systems" },
      { id: "finish", label: "The best possible finish, inside and out" },
      { id: "hands-off", label: "Not having to think about it at all" },
    ],
  },
  {
    id: "paint",
    kind: "choice",
    prompt: "How does the paintwork look today?",
    choices: [
      { id: "good", label: "Glossy and in good order" },
      { id: "dull", label: "Dull, chalky or marked" },
      { id: "unsure", label: "I'm not sure" },
    ],
  },
  {
    id: "care",
    kind: "choice",
    prompt: "Who looks after the yacht at the moment?",
    choices: [
      { id: "crew", label: "Our own crew" },
      { id: "contractors", label: "Several different contractors" },
      { id: "nobody", label: "Nobody on a regular basis" },
    ],
  },
];

export type Answers = Record<string, string>;
export type PackageId = "pkg-essential" | "pkg-complete" | "pkg-managed";

const ORDER: PackageId[] = ["pkg-essential", "pkg-complete", "pkg-managed"];

/** Scores the answers and returns the recommended package with the reasons behind it. */
export function recommend(a: Answers): { id: PackageId; reasons: string[] } {
  let score = 0;
  const reasons: string[] = [];

  if (a.use === "regular") score += 1;
  if (a.use === "intensive") {
    score += 2;
    reasons.push("Heavy use means more frequent cleaning and checks to keep the yacht ready.");
  }
  if (a.priority === "finish") {
    score += 1;
    reasons.push("The best finish needs annual paint correction and interior valeting.");
  }
  if (a.priority === "hands-off") {
    score += 2;
    reasons.push("You'd rather not manage the work, so a monthly visit and one point of contact suit you.");
  }
  if (a.priority === "reliability") {
    reasons.push("Engine servicing, an electrical survey and antifouling cover the essentials of reliability and safety.");
  }
  if (a.paint === "dull") {
    score += 1;
    reasons.push("Dull or marked paintwork needs a full machine correction, included from Complete upwards.");
  }
  if (a.care === "nobody") {
    score += 1;
    reasons.push("With nobody looking after the yacht regularly, scheduled visits stop small problems becoming big ones.");
  }
  if (a.care === "contractors") {
    score += 1;
    reasons.push("One team in place of several contractors means one plan and one point of contact.");
  }
  if (a.care === "crew") score -= 1;

  let level = score >= 4 ? 2 : score >= 2 ? 1 : 0;
  // Paint correction is only in Complete and above; a hands-off owner needs the monthly visits in Managed.
  if (a.priority === "finish" || a.paint === "dull") level = Math.max(level, 1);
  if (a.priority === "hands-off") level = 2;
  const id = ORDER[level];
  if (reasons.length === 0) reasons.push("Your yacht needs the core annual work, done properly and on schedule.");
  return { id, reasons };
}

/** The packages either side of the recommendation, offered as alternatives. */
export function alternatives(id: PackageId): PackageId[] {
  const i = ORDER.indexOf(id);
  return ORDER.filter((_, j) => Math.abs(j - i) === 1);
}

export const LENGTH_MIN = 20;
export const LENGTH_MAX = 150;
export function parseLength(v: string | number): number | null {
  const n = Math.round(Number(v));
  return Number.isFinite(n) && n >= LENGTH_MIN && n <= LENGTH_MAX ? n : null;
}
