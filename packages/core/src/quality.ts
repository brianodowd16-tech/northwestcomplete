/**
 * Know-how and quality: the venue's own SOPs (with an optional quiz and read receipts per version),
 * quality audit / inspection forms with weighted, critical items, and the Pro QR wizard.
 */
export class QualityError extends Error {}

// ---------------------------------------------------------------- SOPs

export const SOP_CATEGORIES = { bar: "Bar", kitchen: "Kitchen", floor: "Floor and service", rooms: "Rooms and housekeeping", opening: "Opening and closing", safety: "Health and safety", cash: "Cash and till", other: "Other" } as const;
export type SopCategory = keyof typeof SOP_CATEGORIES;

export interface QuizQ { q: string; options: string[]; answer: number }

/** Quiz questions written as "Question? | right answer | wrong | wrong" lines (the first answer is right). */
export function parseQuiz(text: string): QuizQ[] {
  const qs = text.split("\n").map((l) => l.trim()).filter(Boolean).map((l) => {
    const [q, ...opts] = l.split("|").map((x) => x.trim()).filter(Boolean);
    if (!q || opts.length < 2) throw new QualityError(`Each question needs at least two answers: "${l.slice(0, 40)}"`);
    return { q, options: opts.slice(0, 4), answer: 0 };
  });
  if (qs.length > 10) throw new QualityError("At most 10 questions");
  return qs;
}

/** Answer order is shuffled per question so the right answer isn't always first (stable per SOP version). */
export function shuffled(qs: QuizQ[], seed: number): QuizQ[] {
  return qs.map((q, i) => {
    const k = (seed + i * 7) % q.options.length;
    const options = [...q.options.slice(k), ...q.options.slice(0, k)];
    return { q: q.q, options, answer: (q.answer - k + q.options.length) % q.options.length };
  });
}

export function gradeQuiz(qs: QuizQ[], answers: number[]) {
  if (!qs.length) return { score: 100, passed: true, wrong: [] as number[] };
  if (answers.length !== qs.length) throw new QualityError("Answer every question");
  const wrong = qs.map((q, i) => (q.answer === answers[i] ? -1 : i)).filter((i) => i >= 0);
  const score = Math.round(((qs.length - wrong.length) / qs.length) * 100);
  return { score, passed: score >= 80, wrong };
}

// ---------------------------------------------------------------- quality audits (inspection forms)

export interface AuditItem { text: string; weight: 1 | 2 | 3; critical: boolean }
export type AuditAnswer = "yes" | "no" | "na";
export const AUDIT_PASS = 85;

/** Items written one per line; "!" at the start marks a critical item, "*" or "**" raise the weight. */
export function parseAuditItems(text: string): AuditItem[] {
  const items = text.split("\n").map((l) => l.trim()).filter(Boolean).map((l) => {
    const critical = l.startsWith("!");
    let s = l.replace(/^!\s*/, "");
    const stars = /^(\*{1,2})\s*/.exec(s);
    s = s.replace(/^\*{1,2}\s*/, "");
    return { text: s.slice(0, 200), weight: (stars ? stars[1].length + 1 : 1) as 1 | 2 | 3, critical };
  });
  if (!items.length) throw new QualityError("Add at least one item");
  if (items.length > 60) throw new QualityError("At most 60 items");
  return items;
}

/** Score = weighted yes ÷ weighted answered (N/A left out). A failed critical item fails the audit outright. */
export function scoreAudit(items: AuditItem[], answers: AuditAnswer[]) {
  if (answers.length !== items.length || answers.some((a) => !["yes", "no", "na"].includes(a))) throw new QualityError("Answer every item (N/A if it doesn't apply)");
  let got = 0, max = 0;
  const failed: number[] = [], criticalFailed: number[] = [];
  items.forEach((it, i) => {
    if (answers[i] === "na") return;
    max += it.weight;
    if (answers[i] === "yes") got += it.weight;
    else { failed.push(i); if (it.critical) criticalFailed.push(i); }
  });
  const score = max ? Math.round((got / max) * 100) : 100;
  return { score, passed: score >= AUDIT_PASS && !criticalFailed.length, failed, criticalFailed };
}

export const STARTER_AUDITS: { name: string; items: string }[] = [
  { name: "Bar standards", items: "! Fridges at 5 °C or colder\n** Glasses clean, polished, no chips\nBack bar clean and stocked\n* Garnishes fresh and covered\n! ID checked for anyone who looks under 25\nTaps clean, drip trays emptied\nMenus and allergen info available\n* Bar top clean and dry\nMusic and lighting at the right level" },
  { name: "Toilets", items: "** Clean floor, toilets and sinks\n! Soap, paper towels or dryer working\nToilet roll stocked\nBins not overflowing\nNo bad smells\nBaby-changing clean (if any)\n* Accessible toilet clear and alarm cord free" },
  { name: "Bedroom inspection", items: "** Bed made to standard, linen spotless\n** Bathroom clean: shower, toilet, sink, mirror\nTowels fresh and full set\n* Hair, dust or marks: none found\nTV, lights, heating and kettle working\nToiletries and tea tray stocked\n! Fire notice on the door, smoke alarm present\nWindows and curtains clean\nWi-Fi details and guest info in place" },
  { name: "Mystery guest visit", items: "* Greeted within a minute\nTable or seat offered promptly\n* Order taken within 5 minutes\n** Food served hot and as described\n! Allergen question answered correctly\nStaff friendly and knowledgeable\nToilets clean\n* Bill correct and payment easy\nThanked and invited back" },
];

// ---------------------------------------------------------------- Pro QR wizard

export const QR_PURPOSES = {
  menu: { name: "Menu and ordering", hint: "Order and pay from the table or bar" },
  review: { name: "Google review", hint: "The same review page for everyone (no rewards)" },
  feedback: { name: "Tell us how we did", hint: "Private feedback straight to the team" },
  whatson: { name: "What's on", hint: "Music, quizzes and sport" },
  book: { name: "Book a table", hint: "Bookings page" },
  jobs: { name: "Jobs", hint: "Your jobs page and application form" },
  join: { name: "Join the loyalty club", hint: "Sign-up page" },
  wifi: { name: "Wi-Fi", hint: "Joins the network: no link, works offline" },
  link: { name: "Any link", hint: "Instagram, a PDF menu, a booking engine…" },
} as const;
export type QrPurpose = keyof typeof QR_PURPOSES;

/** Where a dynamic QR code sends people. It can be changed later without reprinting. */
export function qrTarget(purpose: QrPurpose, appUrl: string, slug: string, link?: string) {
  const v = `${appUrl}/v/${slug}`;
  switch (purpose) {
    case "menu": return v;
    case "review": return `${v}/review`;
    case "feedback": return `${v}/feedback`;
    case "whatson": return `${v}/events`;
    case "book": return `${v}/book`;
    case "jobs": return `${appUrl}/jobs/${slug}`;
    case "join": return `${v}/login`;
    case "link": {
      if (!/^https:\/\/[^\s/$.?#].[^\s]*$/i.test(link ?? "")) throw new QualityError("Enter a full https:// link");
      return link!;
    }
    case "wifi": throw new QualityError("Wi-Fi codes aren't links");
  }
}

/** The standard Wi-Fi QR payload (WIFI:T:WPA;S:name;P:password;;) with its special characters escaped. */
export function wifiPayload(ssid: string, password: string, security: "WPA" | "WEP" | "nopass" = "WPA") {
  if (!ssid.trim()) throw new QualityError("Enter the network name");
  if (security !== "nopass" && password.length < 8) throw new QualityError("Wi-Fi passwords are at least 8 characters");
  const esc = (s: string) => s.replace(/([\\;,:"])/g, "\\$1");
  return `WIFI:T:${security};S:${esc(ssid)};${security === "nopass" ? "" : `P:${esc(password)};`};`;
}

export function qrCode(rand: () => number = Math.random) {
  const a = "abcdefghjkmnpqrstuvwxyz23456789";
  return Array.from({ length: 7 }, () => a[Math.floor(rand() * a.length)]).join("");
}

/** A readable QR needs strong contrast: dark colours only (relative luminance under 0.3). */
export function qrColourOk(hex: string) {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!m) return false;
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 0.3;
}
