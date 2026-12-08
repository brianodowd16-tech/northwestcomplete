// The online consultation: a short set of questions that recommends a package.
// Pure data and functions so the same logic runs on the site and in the preview.

export type Choice = { id: string; label: string; /** Brían's short note once this is chosen. */ note: string };
export type Question =
  | { id: "length"; kind: "length"; prompt: string; help: string }
  | { id: string; kind: "choice"; prompt: string; choices: Choice[] };

export const QUESTIONS: Question[] = [
  { id: "length", kind: "length", prompt: "To begin, how long is your yacht?", help: "Overall length in feet." },
  {
    id: "use",
    kind: "choice",
    prompt: "How do you use her?",
    choices: [
      { id: "occasional", label: "A few times a season", note: "Then the priority is keeping her ready, so she's right whenever you are." },
      { id: "regular", label: "Most weekends in season", note: "Regular use is good for engines. It's the finish that needs more attention." },
      { id: "intensive", label: "Year-round, or chartered", note: "Year-round use in Maltese sun and salt is hard on gelcoat. I'll plan for that." },
    ],
  },
  {
    id: "priority",
    kind: "choice",
    prompt: "What matters most to you?",
    choices: [
      { id: "reliability", label: "Reliable engines and safe systems", note: "Agreed. Everything else follows from a sound engine room." },
      { id: "finish", label: "The best possible finish, inside and out", note: "Understood. A yacht should look as good as she runs." },
      { id: "hands-off", label: "Not having to think about it at all", note: "That's exactly what we're for. You'll have one point of contact: me." },
    ],
  },
  {
    id: "paint",
    kind: "choice",
    prompt: "How does the paintwork look today?",
    choices: [
      { id: "good", label: "Glossy and in good order", note: "Good. We'll keep it that way." },
      { id: "dull", label: "Dull, chalky or marked", note: "That's oxidation, and it's very common here. A full correction brings it back." },
      { id: "unsure", label: "I'm not sure", note: "No problem. I'll assess it on my first visit." },
    ],
  },
  {
    id: "care",
    kind: "choice",
    prompt: "And who looks after her at the moment?",
    choices: [
      { id: "crew", label: "Our own crew", note: "Then we'll work alongside your crew rather than duplicate them." },
      { id: "contractors", label: "Several different contractors", note: "One plan and one team will save you a great deal of coordinating." },
      { id: "nobody", label: "Nobody on a regular basis", note: "Then regular visits will make the biggest difference." },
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
    reasons.push("With the use she gets, she needs more frequent cleaning and checks to stay ready.");
  }
  if (a.priority === "finish") {
    score += 1;
    reasons.push("For the finish you want, she needs annual paint correction and interior valeting.");
  }
  if (a.priority === "hands-off") {
    score += 2;
    reasons.push("You'd rather not manage the work, so I'd visit every month and handle everything myself.");
  }
  if (a.priority === "reliability") {
    reasons.push("Engine servicing, an electrical survey and antifouling cover what matters most for reliability and safety.");
  }
  if (a.paint === "dull") {
    score += 1;
    reasons.push("The paintwork needs a full machine correction, which I'd include.");
  }
  if (a.care === "nobody") {
    score += 1;
    reasons.push("With nobody looking after her regularly, scheduled visits stop small problems becoming expensive ones.");
  }
  if (a.care === "contractors") {
    score += 1;
    reasons.push("One team in place of several contractors means one plan, and one person accountable for it.");
  }
  if (a.care === "crew") score -= 1;

  let level = score >= 4 ? 2 : score >= 2 ? 1 : 0;
  // Paint correction is only in Complete and above; a hands-off owner needs the monthly visits in Managed.
  if (a.priority === "finish" || a.paint === "dull") level = Math.max(level, 1);
  if (a.priority === "hands-off") level = 2;
  const id = ORDER[level];
  if (reasons.length === 0) reasons.push("She needs the core annual work, done properly and on schedule.");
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
