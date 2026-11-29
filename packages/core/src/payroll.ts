/**
 * Irish payroll, gross to net: PAYE and USC on the cumulative basis using each employee's Revenue
 * Payroll Notification (RPN), and PRSI Class A per pay period. Rates that aren't on the RPN (PRSI) are
 * dated below. Cents throughout; tax rounds to the cent each period.
 *
 * Figures (checked Nov 2026; verify against gov.ie / revenue.ie each Budget):
 *  - PRSI Class A employee 4.2% (4.35% from 1 Oct 2026); nil up to €352 a week; PRSI credit up to €12
 *    a week, tapering by 1/6 of earnings over €352, gone at €424.
 *  - Employer 9% on weekly earnings up to €552, 11.25% above (9.15% / 11.4% from 1 Oct 2026).
 *  - USC 2026 bands 0.5% to €12,012, 2% to €28,700, 3% to €70,044, 8% above (normally on the RPN).
 */
import { BooksError } from "./books";

import type { PayFrequency } from "./rota";
export type { PayFrequency };
export const PERIODS: Record<PayFrequency, number> = { weekly: 52, fortnightly: 26, monthly: 12 };

export interface Rpn {
  /** cumulative = normal; week1 = each period on its own; emergency = no RPN yet */
  basis: "cumulative" | "week1" | "emergency";
  taxCreditsAnnualCents: number;
  /** standard rate cut-off point (20% band) for the year */
  srcopAnnualCents: number;
  /** USC bands for the year, as on the RPN */
  usc: { upToAnnualCents: number | null; ratePct: number }[];
  uscExempt: boolean;
  prsiClass: "A1" | "exempt";
}

export const USC_2026: Rpn["usc"] = [
  { upToAnnualCents: 1_201_200, ratePct: 0.5 },
  { upToAnnualCents: 2_870_000, ratePct: 2 },
  { upToAnnualCents: 7_004_400, ratePct: 3 },
  { upToAnnualCents: null, ratePct: 8 },
];

/** A single person's default until their RPN is in (credits €4,000 = personal + employee; band €44,000). */
export const DEFAULT_RPN: Rpn = { basis: "cumulative", taxCreditsAnnualCents: 400_000, srcopAnnualCents: 4_400_000, usc: USC_2026, uscExempt: false, prsiClass: "A1" };

export function prsiRates(payDate: string) {
  const after = payDate >= "2026-10-01";
  return { employee: after ? 4.35 : 4.2, employerLow: after ? 9.15 : 9, employerHigh: after ? 11.4 : 11.25, employerThresholdWeekly: 55_200, nilWeekly: 35_200, creditTopWeekly: 42_400, creditMaxWeekly: 1_200 };
}

export interface YearToDate { grossCents: number; payeCents: number; uscCents: number; periods: number }
export const NO_YTD: YearToDate = { grossCents: 0, payeCents: 0, uscCents: 0, periods: 0 };

export interface PayInput {
  frequency: PayFrequency;
  /** pay period number in the tax year (1-based: week 1, month 1…) */
  period: number;
  payDate: string;
  /** all pay this period, tips included */
  grossCents: number;
  /** tips and gratuities paid through payroll: taxed (PAYE, USC) but not PRSI-able */
  tipsCents: number;
  rpn: Rpn;
  ytd: YearToDate;
}

const r2 = (n: number) => Math.round(n);

/** USC due on `income` with each band scaled to `fraction` of the year. */
function uscOn(income: number, bands: Rpn["usc"], fraction: number) {
  let due = 0, prev = 0;
  for (const b of bands) {
    const top = b.upToAnnualCents === null ? Infinity : b.upToAnnualCents * fraction;
    if (income > prev) due += ((Math.min(income, top) - prev) * b.ratePct) / 100;
    prev = top;
  }
  return due;
}

/** Gross to net for one employee for one pay period. */
export function calculatePay(p: PayInput) {
  if (!Number.isInteger(p.grossCents) || p.grossCents < 0) throw new BooksError("Pay can't be negative");
  if (p.tipsCents > p.grossCents) throw new BooksError("Tips can't be more than pay");
  const n = PERIODS[p.frequency];
  if (!(p.period >= 1 && p.period <= n)) throw new BooksError(`Pay period must be 1 to ${n}`);

  // PAYE
  let paye: number;
  if (p.rpn.basis === "emergency") paye = r2(p.grossCents * 0.4);
  else if (p.rpn.basis === "week1") {
    const cut = p.rpn.srcopAnnualCents / n, cred = p.rpn.taxCreditsAnnualCents / n;
    paye = Math.max(0, r2(Math.min(p.grossCents, cut) * 0.2 + Math.max(0, p.grossCents - cut) * 0.4 - cred));
  } else {
    const cumGross = p.ytd.grossCents + p.grossCents;
    const cut = (p.rpn.srcopAnnualCents * p.period) / n, cred = (p.rpn.taxCreditsAnnualCents * p.period) / n;
    const cumTax = Math.max(0, r2(Math.min(cumGross, cut) * 0.2 + Math.max(0, cumGross - cut) * 0.4 - cred));
    paye = cumTax - p.ytd.payeCents; // negative = a refund of tax overpaid earlier in the year
  }

  // USC
  let usc = 0;
  if (!p.rpn.uscExempt) {
    if (p.rpn.basis === "emergency") usc = r2(p.grossCents * 0.08);
    else if (p.rpn.basis === "week1") usc = r2(uscOn(p.grossCents, p.rpn.usc, 1 / n));
    else usc = r2(uscOn(p.ytd.grossCents + p.grossCents, p.rpn.usc, p.period / n)) - p.ytd.uscCents;
  }

  // PRSI (non-cumulative, on weekly-equivalent earnings, tips excluded)
  const rates = prsiRates(p.payDate);
  const prsiable = p.grossCents - p.tipsCents;
  const weeksIn = 52 / n, weekly = prsiable / weeksIn;
  let ee = 0, er = 0;
  if (p.rpn.prsiClass === "A1" && prsiable > 0) {
    if (weekly > rates.nilWeekly) {
      const credit = weekly <= rates.creditTopWeekly ? Math.max(0, rates.creditMaxWeekly - (weekly - rates.nilWeekly) / 6) : 0;
      ee = r2(Math.max(0, (weekly * rates.employee) / 100 - credit) * weeksIn);
    }
    er = r2((prsiable * (weekly > rates.employerThresholdWeekly ? rates.employerHigh : rates.employerLow)) / 100);
  }

  const net = p.grossCents - paye - usc - ee;
  return {
    grossCents: p.grossCents, tipsCents: p.tipsCents, payeCents: paye, uscCents: usc, employeePrsiCents: ee, employerPrsiCents: er, netCents: net,
    ytd: { grossCents: p.ytd.grossCents + p.grossCents, payeCents: p.ytd.payeCents + paye, uscCents: p.ytd.uscCents + usc, periods: p.ytd.periods + 1 },
  };
}
export type Payslip = ReturnType<typeof calculatePay>;

/** Which pay period of the tax year (calendar year in Ireland) a pay date falls in. */
export function periodNumber(payDate: string, frequency: PayFrequency) {
  const d = new Date(`${payDate}T00:00:00Z`);
  if (frequency === "monthly") return d.getUTCMonth() + 1;
  const day = Math.floor((d.getTime() - Date.UTC(d.getUTCFullYear(), 0, 1)) / 86_400_000);
  return Math.min(PERIODS[frequency], Math.floor(day / (frequency === "weekly" ? 7 : 14)) + 1);
}

/** Net pay as a SEPA credit transfer file (pain.001.001.03) the venue uploads to its bank to pay everyone at once. */
export function sepaPayments(input: { msgId: string; debtorName: string; debtorIban: string; debtorBic?: string; payDate: string; payments: { name: string; iban: string; cents: number; ref: string }[] }) {
  const x = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[c]!).slice(0, 70);
  const iban = (s: string) => s.replace(/\s+/g, "").toUpperCase();
  const ps = input.payments.filter((p) => p.cents > 0);
  const total = ps.reduce((s, p) => s + p.cents, 0);
  const amt = (c: number) => (c / 100).toFixed(2);
  return `<?xml version="1.0" encoding="UTF-8"?>
<Document xmlns="urn:iso:std:iso:20022:tech:xsd:pain.001.001.03"><CstmrCdtTrfInitn>
<GrpHdr><MsgId>${x(input.msgId)}</MsgId><CreDtTm>${new Date().toISOString().slice(0, 19)}</CreDtTm><NbOfTxs>${ps.length}</NbOfTxs><CtrlSum>${amt(total)}</CtrlSum><InitgPty><Nm>${x(input.debtorName)}</Nm></InitgPty></GrpHdr>
<PmtInf><PmtInfId>${x(input.msgId)}</PmtInfId><PmtMtd>TRF</PmtMtd><NbOfTxs>${ps.length}</NbOfTxs><CtrlSum>${amt(total)}</CtrlSum><PmtTpInf><SvcLvl><Cd>SEPA</Cd></SvcLvl><CtgyPurp><Cd>SALA</Cd></CtgyPurp></PmtTpInf>
<ReqdExctnDt>${input.payDate}</ReqdExctnDt><Dbtr><Nm>${x(input.debtorName)}</Nm></Dbtr><DbtrAcct><Id><IBAN>${iban(input.debtorIban)}</IBAN></Id></DbtrAcct><DbtrAgt><FinInstnId>${input.debtorBic ? `<BIC>${x(input.debtorBic)}</BIC>` : "<Othr><Id>NOTPROVIDED</Id></Othr>"}</FinInstnId></DbtrAgt><ChrgBr>SLEV</ChrgBr>
${ps.map((p, i) => `<CdtTrfTxInf><PmtId><EndToEndId>${x(`${input.msgId}-${i + 1}`)}</EndToEndId></PmtId><Amt><InstdAmt Ccy="EUR">${amt(p.cents)}</InstdAmt></Amt><Cdtr><Nm>${x(p.name)}</Nm></Cdtr><CdtrAcct><Id><IBAN>${iban(p.iban)}</IBAN></Id></CdtrAcct><RmtInf><Ustrd>${x(p.ref)}</Ustrd></RmtInf></CdtTrfTxInf>`).join("\n")}
</PmtInf></CstmrCdtTrfInitn></Document>
`;
}

/** Checks an IBAN's mod-97 checksum, so a typo can't send wages to the wrong account. */
export function validIban(v: string) {
  const s = v.replace(/\s+/g, "").toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(s)) return false;
  const moved = (s.slice(4) + s.slice(0, 4)).replace(/[A-Z]/g, (c) => String(c.charCodeAt(0) - 55));
  let rem = 0;
  for (const ch of moved) rem = (rem * 10 + Number(ch)) % 97;
  return rem === 1;
}

/** A payslip as plain text, for email and print. */
export function payslipText(venue: string, name: string, payDate: string, period: string, hours: number, s: Payslip) {
  const e = (c: number) => `€${(c / 100).toFixed(2)}`;
  return [
    `Payslip from ${venue}`, `${name} · paid ${payDate} · ${period}`, "",
    `Hours worked: ${hours.toFixed(2)}`, `Gross pay: ${e(s.grossCents)}${s.tipsCents ? ` (including tips ${e(s.tipsCents)})` : ""}`,
    `PAYE: ${e(s.payeCents)}`, `USC: ${e(s.uscCents)}`, `PRSI: ${e(s.employeePrsiCents)}`, `Net pay: ${e(s.netCents)}`, "",
    `Year to date: gross ${e(s.ytd.grossCents)} · PAYE ${e(s.ytd.payeCents)} · USC ${e(s.ytd.uscCents)}`,
    `Your employer paid PRSI of ${e(s.employerPrsiCents)} on top.`,
  ].join("\n");
}
