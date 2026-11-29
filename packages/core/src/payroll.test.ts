import { describe, expect, it } from "vitest";
import { DEFAULT_RPN, NO_YTD, calculatePay, periodNumber, sepaPayments, validIban } from "./payroll";

const week = (gross: number, period = 1, payDate = "2026-06-05", ytd = NO_YTD, rpn = DEFAULT_RPN, tips = 0) => calculatePay({ frequency: "weekly", period, payDate, grossCents: gross, tipsCents: tips, rpn, ytd });

describe("Irish gross to net (2026)", () => {
  it("€500 a week, single person, week 1", () => {
    const s = week(50000);
    // PAYE: 20% × 500 = 100 − credits 4000/52 = 76.92 → 23.08
    expect(s.payeCents).toBe(2308);
    // USC: 0.5% × 231 + 2% × (500 − 231) = 1.155 + 5.38 = 6.54 (bands /52)
    expect(s.uscCents).toBe(654);
    // PRSI: 4.2% × 500 = 21.00 (no credit above €424); employer 9% (≤ €552) = 45.00
    expect([s.employeePrsiCents, s.employerPrsiCents]).toEqual([2100, 4500]);
    expect(s.netCents).toBe(50000 - 2308 - 654 - 2100);
  });

  it("PRSI: nil up to €352, tapered credit to €424, employer higher rate over €552, new rates from October", () => {
    expect(week(35000).employeePrsiCents).toBe(0);
    // €400: 4.2% = 16.80 − credit (12 − 48/6 = 4) = 12.80
    expect(week(40000).employeePrsiCents).toBe(1280);
    expect(week(60000).employerPrsiCents).toBe(6750); // 11.25%
    expect(week(60000, 41, "2026-10-09").employeePrsiCents).toBe(2610); // 4.35%
    expect(week(60000, 41, "2026-10-09").employerPrsiCents).toBe(6840); // 11.4%
  });

  it("tips are taxed but not PRSI-able", () => {
    const s = week(50000, 1, "2026-06-05", NO_YTD, DEFAULT_RPN, 15000);
    expect(s.employerPrsiCents).toBe(Math.round(35000 * 0.09));
    expect(s.employeePrsiCents).toBe(0);
    expect(s.payeCents).toBe(2308);
  });

  it("cumulative: a quiet week after a busy one refunds tax overpaid", () => {
    const w1 = week(150000);
    const w2 = week(0, 2, "2026-06-12", w1.ytd);
    expect(w2.payeCents).toBeLessThan(0);
    expect(w1.ytd.periods).toBe(1);
    expect(w2.ytd.payeCents).toBe(Math.max(0, Math.round(Math.min(150000, (4400000 * 2) / 52) * 0.2 + Math.max(0, 150000 - (4400000 * 2) / 52) * 0.4 - (400000 * 2) / 52)));
  });

  it("emergency basis without an RPN: 40% and 8% USC", () => {
    const s = week(50000, 1, "2026-06-05", NO_YTD, { ...DEFAULT_RPN, basis: "emergency" });
    expect([s.payeCents, s.uscCents]).toEqual([20000, 4000]);
  });

  it("knows the period, checks IBANs, builds a SEPA salary file", () => {
    expect(periodNumber("2026-01-02", "weekly")).toBe(1);
    expect(periodNumber("2026-11-27", "monthly")).toBe(11);
    expect(validIban("IE29 AIBK 9311 5212 3456 78")).toBe(true);
    expect(validIban("IE29 AIBK 9311 5212 3456 79")).toBe(false);
    const x = sepaPayments({ msgId: "PAY-2026-48", debtorName: "MJ O'Connor's", debtorIban: "IE29AIBK93115212345678", payDate: "2026-11-27", payments: [{ name: "Aoife Byrne", iban: "IE29AIBK93115212345678", cents: 41234, ref: "Wages wk 48" }] });
    expect(x).toContain("<CtrlSum>412.34</CtrlSum>");
    expect(x).toContain("MJ O&apos;Connor&apos;s");
    expect(x).toContain("<Cd>SALA</Cd>");
  });
});
