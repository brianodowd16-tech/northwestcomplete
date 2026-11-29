import { BooksError, DEFAULT_RPN, NO_YTD, calculatePay, decryptSecret, encryptSecret, payrollPeriod, payslipText, periodNumber, sepaPayments, validIban, type PayFrequency, type Rpn, type YearToDate } from "@round/core";
import { and, desc, eq, gte, lt, ne } from "drizzle-orm";
import { withTenant } from "./index";
import { assertUnlocked } from "./ledger";
import { queueEmail } from "./platform";
import { payrollData } from "./rota";
import * as t from "./schema";
import type { Staff, Venue } from "./services";

/**
 * Complete payroll: pay from clock-ins (with tips and the Sunday premium), PAYE/USC on the cumulative basis
 * from each employee's RPN figures, PRSI, payslips, a SEPA file for net pay, the figures for the Revenue
 * payroll submission, and the run in Books. No PPS numbers are stored.
 */

export async function employees(venue: Venue) {
  return withTenant(venue.tenantId, async (tx) => {
    const staff = await tx.select({ id: t.staffUser.id, name: t.staffUser.name, email: t.staffUser.email, role: t.staffUser.role }).from(t.staffUser).where(eq(t.staffUser.venueId, venue.id));
    const pay = await tx.select().from(t.employeePay).where(eq(t.employeePay.venueId, venue.id));
    return staff.map((s) => {
      const p = pay.find((x) => x.staffId === s.id);
      return { ...s, pay: p ? { frequency: p.frequency as PayFrequency, rpn: p.rpn as Rpn, ibanLast4: p.ibanLast4, employmentId: p.employmentId, active: p.active, priorYtd: (p.priorYtd as YearToDate | null) ?? null } : null };
    });
  });
}

export interface EmployeeInput { frequency: PayFrequency; rpn: Partial<Rpn>; iban?: string; employmentId?: string; priorGrossCents?: number; priorPayeCents?: number; priorUscCents?: number; active?: boolean }

/** Saves an employee's pay set-up. The IBAN is checked and stored encrypted. */
export async function saveEmployeePay(venue: Venue, staffId: string, input: EmployeeInput, secretsKey: string) {
  const rpn: Rpn = { ...DEFAULT_RPN, ...input.rpn, usc: input.rpn.usc ?? DEFAULT_RPN.usc };
  if (!["cumulative", "week1", "emergency"].includes(rpn.basis)) throw new BooksError("Pick the tax basis from the RPN");
  if (!(rpn.taxCreditsAnnualCents >= 0 && rpn.srcopAnnualCents >= 0)) throw new BooksError("Tax credits and the rate band can't be negative");
  const iban = input.iban?.replace(/\s+/g, "").toUpperCase();
  if (iban && !validIban(iban)) throw new BooksError("That IBAN doesn't look right: check it");
  const prior = input.priorGrossCents ? { grossCents: input.priorGrossCents, payeCents: input.priorPayeCents ?? 0, uscCents: input.priorUscCents ?? 0, periods: 0 } : null;
  await withTenant(venue.tenantId, async (tx) => {
    const [s] = await tx.select().from(t.staffUser).where(and(eq(t.staffUser.id, staffId), eq(t.staffUser.venueId, venue.id)));
    if (!s) throw new BooksError("Not on this venue's team");
    const values = {
      tenantId: venue.tenantId, venueId: venue.id, staffId, frequency: input.frequency, rpn, employmentId: String(input.employmentId ?? "").slice(0, 30), priorYtd: prior, active: input.active !== false,
      ...(iban ? { ibanEnc: encryptSecret(iban, secretsKey), ibanLast4: iban.slice(-4) } : {}),
    };
    await tx.insert(t.employeePay).values(values).onConflictDoUpdate({ target: [t.employeePay.venueId, t.employeePay.staffId], set: values });
  });
}

/** Each employee's figures to date in the tax year, from final payslips (plus pay from a previous job). */
async function yearToDate(venue: Venue, staffId: string, year: number, prior: YearToDate | null): Promise<YearToDate> {
  const rows = await withTenant(venue.tenantId, (tx) =>
    tx
      .select({ p: t.payslip, run: t.payrollRun })
      .from(t.payslip)
      .innerJoin(t.payrollRun, eq(t.payrollRun.id, t.payslip.runId))
      .where(and(eq(t.payslip.staffId, staffId), eq(t.payrollRun.venueId, venue.id), eq(t.payrollRun.status, "final"), gte(t.payrollRun.payDate, `${year}-01-01`), lt(t.payrollRun.payDate, `${year + 1}-01-01`))),
  );
  const base = prior ?? NO_YTD;
  return rows.reduce((a, r) => ({ grossCents: a.grossCents + r.p.grossCents, payeCents: a.payeCents + r.p.payeCents, uscCents: a.uscCents + r.p.uscCents, periods: a.periods + 1 }), base);
}

/**
 * Drafts a pay run for one pay frequency: hours and pay from clock-ins, tips shared by hours, then gross to net
 * for everyone set up on that frequency. Re-drafting the same period replaces the draft.
 */
export async function draftPayRun(staff: Staff, venue: Venue, input: { frequency: PayFrequency; periodStart: string; periodEnd: string; payDate: string }) {
  for (const d of [input.periodStart, input.periodEnd, input.payDate]) if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) throw new BooksError("Pick the period and pay date");
  if (input.periodEnd < input.periodStart) throw new BooksError("The period ends before it starts");
  await assertUnlocked(venue, input.periodEnd);
  const emps = (await employees(venue)).filter((e) => e.pay?.active && e.pay.frequency === input.frequency);
  if (!emps.length) throw new BooksError(`Nobody is set up for ${input.frequency} pay yet`);
  const from = new Date(`${input.periodStart}T00:00:00Z`), to = new Date(new Date(`${input.periodEnd}T00:00:00Z`).getTime() + 86_400_000);
  const d = await payrollData(venue, from, to);
  const rows = payrollPeriod(d.shifts, { until: to, tz: venue.timezone, sundayPremiumPct: venue.sundayPremiumPct, tipsCents: d.tipsCents });
  const period = periodNumber(input.payDate, input.frequency), year = Number(input.payDate.slice(0, 4));
  const slips: { e: (typeof emps)[number]; r: (typeof rows)[number] | undefined; s: ReturnType<typeof calculatePay> }[] = [];
  for (const e of emps) {
    const r = rows.find((x) => x.staffId === e.id);
    const gross = (r?.grossCents ?? 0) + (r?.tipsCents ?? 0);
    const s = calculatePay({ frequency: input.frequency, period, payDate: input.payDate, grossCents: gross, tipsCents: r?.tipsCents ?? 0, rpn: e.pay!.rpn, ytd: await yearToDate(venue, e.id, year, e.pay!.priorYtd) });
    slips.push({ e, r, s });
  }
  const sum = (f: (x: ReturnType<typeof calculatePay>) => number) => slips.reduce((a, x) => a + f(x.s), 0);
  return withTenant(venue.tenantId, async (tx) => {
    const [old] = await tx.select().from(t.payrollRun).where(and(eq(t.payrollRun.venueId, venue.id), eq(t.payrollRun.periodEnd, input.periodEnd)));
    if (old?.status === "final") throw new BooksError("That period is already paid");
    if (old) {
      await tx.delete(t.payslip).where(eq(t.payslip.runId, old.id));
      await tx.delete(t.payrollRun).where(eq(t.payrollRun.id, old.id));
    }
    const [run] = await tx
      .insert(t.payrollRun)
      .values({
        tenantId: venue.tenantId, venueId: venue.id, provider: "complete", status: "draft", periodStart: input.periodStart, periodEnd: input.periodEnd, payDate: input.payDate,
        grossCents: sum((s) => s.grossCents), tipsCents: sum((s) => s.tipsCents), employerPrsiCents: sum((s) => s.employerPrsiCents), payeCents: sum((s) => s.payeCents), uscCents: sum((s) => s.uscCents),
        employeePrsiCents: sum((s) => s.employeePrsiCents), otherDeductionsCents: 0, netCents: sum((s) => s.netCents), staffId: staff.id,
      })
      .returning();
    await tx.insert(t.payslip).values(slips.map(({ e, r, s }) => ({
      tenantId: venue.tenantId, venueId: venue.id, runId: run.id, staffId: e.id, name: e.name, period, minutes: r?.minutes ?? 0,
      grossCents: s.grossCents, tipsCents: s.tipsCents, payeCents: s.payeCents, uscCents: s.uscCents, employeePrsiCents: s.employeePrsiCents, employerPrsiCents: s.employerPrsiCents, netCents: s.netCents, ytd: s.ytd,
    })));
    return run;
  });
}

/**
 * Checks a draft against the same period run in the venue's current payroll software. Each total must agree to
 * within €1; the first match unlocks approving Complete pay runs. Returns the differences either way.
 */
export async function checkPayRun(venue: Venue, runId: string, theirs: { payeCents: number; uscCents: number; employeePrsiCents: number; employerPrsiCents: number; netCents: number }) {
  const [run] = await withTenant(venue.tenantId, (tx) => tx.select().from(t.payrollRun).where(and(eq(t.payrollRun.id, runId), eq(t.payrollRun.venueId, venue.id))));
  if (!run) throw new BooksError("Pay run not found");
  const rows = (["payeCents", "uscCents", "employeePrsiCents", "employerPrsiCents", "netCents"] as const).map((k) => ({ figure: k, ours: run[k], theirs: theirs[k], diff: run[k] - theirs[k] }));
  const ok = rows.every((r) => Math.abs(r.diff) <= 100);
  if (ok) await withTenant(venue.tenantId, (tx) => tx.update(t.venue).set({ payrollVerifiedAt: new Date() }).where(eq(t.venue.id, venue.id)));
  return { ok, rows };
}

/** Approves a draft: it goes into Books, and everyone gets their payslip by email. */
export async function approvePayRun(staff: Staff, venue: Venue, runId: string) {
  const [v] = await withTenant(venue.tenantId, (tx) => tx.select({ ok: t.venue.payrollVerifiedAt }).from(t.venue).where(eq(t.venue.id, venue.id)));
  if (!v?.ok) throw new BooksError("Before the first approval, check one draft against your current payroll software (below the run): the totals must agree to within €1");
  const { run, slips, emails } = await withTenant(venue.tenantId, async (tx) => {
    const [run] = await tx.update(t.payrollRun).set({ status: "final" }).where(and(eq(t.payrollRun.id, runId), eq(t.payrollRun.venueId, venue.id), eq(t.payrollRun.status, "draft"))).returning();
    if (!run) throw new BooksError("Only a draft can be approved");
    const slips = await tx.select().from(t.payslip).where(eq(t.payslip.runId, run.id));
    const emails = await tx.select({ id: t.staffUser.id, email: t.staffUser.email }).from(t.staffUser).where(eq(t.staffUser.venueId, venue.id));
    await tx.insert(t.auditLog).values({ tenantId: venue.tenantId, actor: `staff:${staff.id}`, action: "payroll_approved", entity: `payroll_run:${run.id}`, detail: { net: run.netCents, people: slips.length } });
    return { run, slips, emails };
  });
  for (const p of slips) {
    const to = emails.find((e) => e.id === p.staffId)?.email;
    if (to) await queueEmail({ to, subject: `Your payslip from ${venue.name} (${run.payDate})`, text: payslipText(venue.name, p.name, run.payDate, `${run.periodStart} to ${run.periodEnd}`, p.minutes / 60, { ...p, ytd: p.ytd as YearToDate }), dedupeKey: `payslip:${p.id}` });
  }
  return run;
}

export async function payRuns(venue: Venue) {
  return withTenant(venue.tenantId, async (tx) => {
    const runs = await tx.select().from(t.payrollRun).where(eq(t.payrollRun.venueId, venue.id)).orderBy(desc(t.payrollRun.periodEnd)).limit(40);
    const slips = runs.length ? await tx.select().from(t.payslip).where(eq(t.payslip.venueId, venue.id)) : [];
    return runs.map((r) => ({ ...r, slips: slips.filter((s) => s.runId === r.id) }));
  });
}

/** A staff member's own payslips (final runs only). */
export async function myPayslips(staff: Staff) {
  return withTenant(staff.tenantId, (tx) =>
    tx.select({ p: t.payslip, run: t.payrollRun }).from(t.payslip).innerJoin(t.payrollRun, eq(t.payrollRun.id, t.payslip.runId)).where(and(eq(t.payslip.staffId, staff.id), eq(t.payrollRun.status, "final"))).orderBy(desc(t.payrollRun.payDate)).limit(30),
  );
}

/** The SEPA file to pay everyone's net pay from the venue's bank account in one upload. */
export async function payRunSepa(venue: Venue, runId: string, fromIban: string, secretsKey: string) {
  if (!validIban(fromIban)) throw new BooksError("Enter the IBAN you pay wages from");
  return withTenant(venue.tenantId, async (tx) => {
    const [run] = await tx.select().from(t.payrollRun).where(and(eq(t.payrollRun.id, runId), eq(t.payrollRun.venueId, venue.id), ne(t.payrollRun.status, "draft")));
    if (!run) throw new BooksError("Approve the pay run first");
    const slips = await tx.select().from(t.payslip).where(eq(t.payslip.runId, run.id));
    const pays = await tx.select().from(t.employeePay).where(eq(t.employeePay.venueId, venue.id));
    const missing = slips.filter((s) => s.netCents > 0 && !pays.find((p) => p.staffId === s.staffId)?.ibanEnc).map((s) => s.name);
    if (missing.length) throw new BooksError(`No IBAN for ${missing.join(", ")}: add it under Employees`);
    return sepaPayments({
      msgId: `WAGES-${run.payDate}`, debtorName: venue.name, debtorIban: fromIban, payDate: run.payDate,
      payments: slips.map((s) => ({ name: s.name, iban: decryptSecret(pays.find((p) => p.staffId === s.staffId)!.ibanEnc!, secretsKey), cents: s.netCents, ref: `Wages to ${run.periodEnd}` })),
    });
  });
}

/** The figures for each employee's line in the Revenue payroll submission (no PPS numbers: ROS has them). */
export async function revenueSubmissionCsv(venue: Venue, runId: string) {
  return withTenant(venue.tenantId, async (tx) => {
    const [run] = await tx.select().from(t.payrollRun).where(and(eq(t.payrollRun.id, runId), eq(t.payrollRun.venueId, venue.id)));
    if (!run) throw new BooksError("Not found");
    const slips = await tx.select().from(t.payslip).where(eq(t.payslip.runId, run.id));
    const pays = await tx.select().from(t.employeePay).where(eq(t.employeePay.venueId, venue.id));
    const e = (c: number) => (c / 100).toFixed(2);
    const rows = slips.map((s) => {
      const p = pays.find((x) => x.staffId === s.staffId);
      return [p?.employmentId ?? "", `"${s.name.replace(/"/g, '""')}"`, run.payDate, e(s.grossCents), e(s.grossCents), e(s.grossCents - s.tipsCents), e(s.payeCents), e(s.uscCents), e(s.employeePrsiCents), e(s.employerPrsiCents), (p?.rpn as Rpn | undefined)?.prsiClass ?? "A1", String(Math.round(s.minutes / 60))];
    });
    return ["Employment ID,Name,Pay date,Gross pay,Pay for income tax,Pay for PRSI,Income tax,USC,Employee PRSI,Employer PRSI,PRSI class,Insurable hours", ...rows.map((r) => r.join(","))].join("\r\n") + "\r\n";
  });
}
