/**
 * HR for hospitality (the Alkimii features a venue needs): hiring stages, written terms of employment,
 * onboarding steps, annual and sick leave under Irish law, and the noticeboard.
 */
export class PeopleError extends Error {}

export const HIRE_STAGES = ["new", "interview", "offer", "hired", "declined"] as const;
export type HireStage = (typeof HIRE_STAGES)[number];
export const STAGE_NAMES: Record<HireStage, string> = { new: "New", interview: "Interview", offer: "Offer", hired: "Hired", declined: "Not this time" };

/** Unsuccessful applications are deleted after this many days (GDPR: kept no longer than needed). */
export const APPLICANT_RETENTION_DAYS = 180;

export const RIGHT_TO_WORK = {
  eu: "Irish, EU, EEA or Swiss citizen",
  uk: "UK citizen",
  stamp1: "Stamp 1 (employment permit)",
  stamp1g: "Stamp 1G",
  stamp2: "Stamp 2 (student: 20 hours a week in term)",
  stamp4: "Stamp 4",
  other: "Other permission",
} as const;
export type RightToWork = keyof typeof RIGHT_TO_WORK;
/** Permissions that expire, so the expiry date is required. */
export const RTW_EXPIRES: RightToWork[] = ["stamp1", "stamp1g", "stamp2", "stamp4", "other"];

export interface ContractTerms {
  employer: string;
  employerAddress: string;
  employee: string;
  jobTitle: string;
  startDate: string;
  /** null for permanent */
  endDate: string | null;
  hourlyRateCents: number;
  weeklyHours: number;
  /** months, 0 for none (Irish law: at most 6) */
  probationMonths: number;
  sundayPremium: string;
}

const eur = (c: number) => `€${(c / 100).toFixed(2)}`;

/**
 * The written statement of terms. The five core terms (Terms of Employment (Information) Act 1994,
 * as amended in 2018) must be given within 5 days of starting; the rest within a month.
 */
export function contractText(c: ContractTerms) {
  if (!c.employee.trim() || !c.jobTitle.trim()) throw new PeopleError("Name and job title are needed");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(c.startDate)) throw new PeopleError("Enter the start date");
  if (c.hourlyRateCents <= 0) throw new PeopleError("Enter the hourly rate");
  if (!(c.weeklyHours > 0 && c.weeklyHours <= 48)) throw new PeopleError("Weekly hours: more than 0, at most 48");
  if (c.probationMonths < 0 || c.probationMonths > 6) throw new PeopleError("Probation can be at most 6 months");
  return [
    `STATEMENT OF TERMS OF EMPLOYMENT`,
    ``,
    `1. Employer: ${c.employer}, ${c.employerAddress}`,
    `2. Employee: ${c.employee}`,
    `3. Job title: ${c.jobTitle}. Place of work: ${c.employer}, ${c.employerAddress}.`,
    `4. Start date: ${c.startDate}. ${c.endDate ? `This is a fixed-term contract ending on ${c.endDate}.` : "This is a permanent contract."}`,
    `5. Pay: ${eur(c.hourlyRateCents)} an hour, paid weekly by bank transfer, with PAYE, USC and PRSI deducted. Sunday work: ${c.sundayPremium}. Tips and gratuities are shared by hours worked and are separate from pay.`,
    `6. Hours: about ${c.weeklyHours} hours a week, on a published rota (at least 24 hours' notice of changes where possible), within the 48-hour average week, with the rest breaks the Organisation of Working Time Act 1997 requires.`,
    `7. Holidays: 8% of hours worked (at most 4 working weeks a year), plus public holidays as the law provides.`,
    `8. Sick leave: statutory sick pay under the Sick Leave Act 2022 (a medical certificate is needed).`,
    `9. Probation: ${c.probationMonths ? `${c.probationMonths} months` : "none"}.`,
    `10. Notice: as the Minimum Notice and Terms of Employment Act 1973 provides (at least one week after 13 weeks' service).`,
    `11. Pension: no occupational scheme; auto-enrolment (My Future Fund) applies where you qualify.`,
    `12. Policies: the staff handbook and must-read notices in Complete form part of these terms. Grievance and disciplinary procedures follow the Code of Practice (S.I. 146 of 2000).`,
  ].join("\n");
}

/** What a new starter still has to do. */
export function onboardingSteps(s: { contractSigned: boolean; rightToWork: boolean; mustReadLeft: number; coursesLeft: number; payrollReady: boolean }) {
  return [
    { key: "contract", label: "Sign your contract", done: s.contractSigned },
    { key: "rtw", label: "Right to work recorded", done: s.rightToWork },
    { key: "notices", label: "Read the handbook and must-read notices", done: s.mustReadLeft === 0 },
    { key: "training", label: "Finish the food safety, allergen and alcohol courses", done: s.coursesLeft === 0 },
    { key: "payroll", label: "Payroll details (RPN and bank) added by the manager", done: s.payrollReady },
  ];
}

export const LEAVE_KINDS = { annual: "Annual leave", sick: "Sick leave", unpaid: "Unpaid leave", other: "Other (compassionate, parental, force majeure)" } as const;
export type LeaveKind = keyof typeof LEAVE_KINDS;
/** Statutory sick pay days a year (Sick Leave Act 2022, 5 days from 2025). */
export const SICK_PAY_DAYS = 5;

/** Days between two dates, inclusive. */
export function leaveDays(from: string, to: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) throw new PeopleError("Choose the dates");
  const n = Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1;
  if (n < 1) throw new PeopleError("The end date is before the start");
  if (n > 31) throw new PeopleError("At most 31 days at a time");
  return n;
}

/** Each date from `from` to `to`, inclusive. */
export function eachDay(from: string, to: string) {
  const out: string[] = [];
  for (let t = Date.parse(from); t <= Date.parse(to); t += 86_400_000) out.push(new Date(t).toISOString().slice(0, 10));
  return out;
}

/**
 * Annual leave earned so far this leave year (Organisation of Working Time Act 1997, s.19): 8% of hours
 * worked, capped at 4 working weeks of the person's average week. Hours, to one decimal.
 */
export function holidayEarned(workedMinutes: number, weeksElapsed: number) {
  const earned = workedMinutes * 0.08;
  const avgWeek = weeksElapsed > 0 ? workedMinutes / Math.max(1, weeksElapsed) : 0;
  return Math.round(Math.min(earned, avgWeek * 4) / 6) / 10;
}

export const POST_KINDS = { notice: "Notice", must_read: "Must read", shoutout: "Shout-out" } as const;
export type PostKind = keyof typeof POST_KINDS;
