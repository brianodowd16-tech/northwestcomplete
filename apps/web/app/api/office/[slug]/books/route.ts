import { BANKS, journalCsv, localDate, parsePayRunsCsv, parseStatement, PAYROLL_DIRECTORY, type BankKind } from "@round/core";
import { addBill, deleteBill, fileVatReturn, markBillPaid, venueJournals } from "@round/db/books";
import * as L from "@round/db/ledger";
import * as P from "@round/db/payroll";
import * as S from "@round/db/spending";
import { CHART } from "@round/core";
const receiptToBillWeb = S.receiptToBill;
import { readReceipt } from "@/lib/receipts";
import { assistantConfigured } from "@/lib/assistant";
import { managerFor } from "@/lib/office";
import { appUrl, errorJson, json, secretsKey } from "@/lib/server";

/** The journals for a date range as CSV, for the accountant. */
export async function GET(req: Request, ctx: { params: Promise<{ slug: string }> }) {
  const m = await managerFor((await ctx.params).slug);
  if (m instanceof Response) return m;
  const q = new URL(req.url).searchParams, from = q.get("from") ?? "", to = q.get("to") ?? "";
  try {
    if (q.get("sepa")) {
      const key = secretsKey();
      if (!key) return new Response("SECRETS_KEY isn't set", { status: 500 });
      const xml = await P.payRunSepa(m.venue, q.get("sepa")!, q.get("iban") ?? "", key);
      return new Response(xml, { headers: { "Content-Type": "application/xml", "Content-Disposition": `attachment; filename="wages-${m.venue.slug}.xml"` } });
    }
    if (q.get("revenue")) {
      return new Response(await P.revenueSubmissionCsv(m.venue, q.get("revenue")!), { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="revenue-payroll-${m.venue.slug}.csv"` } });
    }
  } catch (e) {
    return new Response(String(e instanceof Error ? e.message : e), { status: 400 });
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) return new Response("Bad request", { status: 400 });
  const csv = journalCsv(await venueJournals(m.venue, from, to));
  return new Response(csv, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="complete-books-${m.venue.slug}-${from}-to-${to}.csv"` } });
}

const euros = (v: unknown) => {
  const t = String(v ?? "").replace(/[€\s]/g, "");
  return Math.round(Number(t.includes(",") && !t.includes(".") ? t.replace(",", ".") : t.replace(/,/g, "")) * 100) || 0;
};

/** Every Books action: bills, VAT, bank, invoices, journals, pay runs, lock. */
export async function POST(req: Request, ctx: { params: Promise<{ slug: string }> }) {
  try {
    const m = await managerFor((await ctx.params).slug);
    if (m instanceof Response) return m;
    const b = (await req.json()) as Record<string, string>;
    const { venue, staff } = m;
    const today = localDate(new Date(), venue.timezone);
    switch (b.action) {
      case "bill":
        await addBill(staff, venue, { date: b.date || today, supplier: b.supplier, account: b.account, net: euros(b.net), vatRate: Number(b.vatRate), paid: b.paid === "on", note: b.note, lifeMonths: b.account === "1400" ? Number(b.lifeYears || 5) * 12 : null, claimStaffId: b.claimStaffId || null });
        await L.autoReconcile(venue);
        return json({ message: "Bill added" });
      case "paid":
        await markBillPaid(venue, String(b.id ?? ""), today);
        return json({ message: "Marked paid" });
      case "delete":
        await deleteBill(venue, String(b.id ?? ""));
        return json({ message: "Removed" });
      case "file-vat": {
        const f = await fileVatReturn(staff, venue, String(b.date ?? today));
        return json({ message: f.T3 ? `Marked as filed: €${f.T3} to pay` : `Marked as filed: €${f.T4} to reclaim` });
      }
      case "bank-add":
        await L.addBankAccount(venue, b.kind as BankKind);
        return json({ message: `${BANKS[b.kind as BankKind]?.name ?? "Bank"} added` });
      case "statement": {
        if (!(b.kind in BANKS)) return json({ error: "Pick the account" }, 400);
        const r = await L.importLines(venue, b.kind as BankKind, parseStatement(String(b.csv ?? "")));
        return json({ message: `${r.added} new lines, ${r.matched} reconciled automatically` });
      }
      case "match":
        await L.applyMatch(venue, String(b.id ?? ""), String(b.ref ?? ""));
        return json({ message: "Reconciled" });
      case "categorise":
        await L.categorise(venue, String(b.id ?? ""), String(b.account ?? ""), Number(b.vatRate), b.remember === "on");
        return json({ message: b.remember === "on" ? "Reconciled, and remembered for next time" : "Reconciled" });
      case "unreconcile":
        await L.unreconcile(venue, String(b.id ?? ""));
        return json({ message: "Undone" });
      case "invoice": {
        const lines = [0, 1, 2].map((i) => ({ description: b[`d${i}`] ?? "", netCents: euros(b[`n${i}`]), vatRate: Number(b[`v${i}`] ?? 23) }));
        const kind = b.kind === "quote" ? "quote" : b.kind === "credit" ? "credit" : "invoice";
        const inv = await L.createInvoice(staff, venue, { customer: b.customer, email: b.email, date: b.date || today, dueDays: Number(b.dueDays || 14), lines, kind, repeatMonths: Number(b.repeat || 0) || null, appUrl: appUrl() });
        return json({ message: `${inv.number} ${inv.email ? "sent" : "created"}` });
      }
      case "accept-quote": {
        const inv = await L.acceptQuote(staff, venue, String(b.id ?? ""), appUrl());
        return json({ message: `Accepted: ${inv.number} created` });
      }
      case "statement":
        await L.emailStatement(venue, String(b.customer ?? ""), appUrl());
        return json({ message: "Statement sent" });
      case "budget":
        await L.setBudget(venue, String(b.account ?? ""), euros(b.monthly));
        return json({ message: "Budget saved" });
      case "receipt": {
        if (!assistantConfigured()) return json({ error: "Receipt reading needs ANTHROPIC_API_KEY on the server" }, 503);
        const m2 = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(String(b.image ?? ""));
        if (!m2) return json({ error: "Send a JPEG, PNG or WebP photo" }, 400);
        const r = await readReceipt(m2[2], m2[1] as "image/jpeg" | "image/png" | "image/webp");
        if (b.lineId) {
          // A receipt for a card line already in the bank: file the line with it.
          const bill = await S.receiptForLine(venue, String(b.lineId), r, b.unit || null);
          return json({ message: `${r.supplier}: filed under ${CHART[bill.account].name}${bill.vatCents ? "" : " (no VAT back on meals, drinks or travel)"}` });
        }
        const bill = receiptToBillWeb(r);
        await addBill(staff, venue, { date: r.date ?? today, supplier: r.supplier, account: bill.account, net: bill.netCents, vatRate: bill.vatRate, paid: false, lifeMonths: r.category === "1400" ? 60 : null, claimStaffId: b.claimStaffId || null, note: "Read from a receipt" });
        return json({ message: `Added: ${r.supplier}, €${(r.totalCents / 100).toFixed(2)}${b.claimStaffId ? " (expense claim)" : ""}. It matches the card payment when that reaches the bank.` });
      }
      case "spender":
        await S.addSpendLink(venue, { contact: b.contact, label: b.label, paidWith: b.paidWith === "own_money" ? "own_money" : "company_card", staffId: b.staffId || null, defaultUnit: b.unit || null });
        return json({ message: "Linked: their business purchases on Complete now come straight in" });
      case "spender-remove":
        await S.removeSpendLink(venue, String(b.id ?? ""));
        return json({ message: "Removed" });
      case "units":
        await S.setUnits(venue, String(b.units ?? "").split(","));
        return json({ message: "Business units saved" });
      case "employee": {
        const key = secretsKey();
        if (!key) return json({ error: "SECRETS_KEY isn't set on the server" }, 500);
        await P.saveEmployeePay(venue, String(b.staffId ?? ""), {
          frequency: b.frequency === "monthly" ? "monthly" : b.frequency === "fortnightly" ? "fortnightly" : "weekly",
          rpn: { basis: b.basis === "week1" ? "week1" : b.basis === "emergency" ? "emergency" : "cumulative", taxCreditsAnnualCents: euros(b.credits), srcopAnnualCents: euros(b.srcop), uscExempt: b.uscExempt === "on", prsiClass: b.prsiExempt === "on" ? "exempt" : "A1" },
          iban: b.iban || undefined, employmentId: b.employmentId, priorGrossCents: euros(b.priorGross) || undefined, priorPayeCents: euros(b.priorPaye), priorUscCents: euros(b.priorUsc), active: b.active === "on",
        }, key);
        return json({ message: "Saved" });
      }
      case "payroll-draft": {
        const run = await P.draftPayRun(staff, venue, { frequency: b.frequency === "monthly" ? "monthly" : b.frequency === "fortnightly" ? "fortnightly" : "weekly", periodStart: b.periodStart, periodEnd: b.periodEnd, payDate: b.payDate || b.periodEnd });
        return json({ message: `Draft ready: net pay €${(run.netCents / 100).toFixed(2)}. Check it, then approve.` });
      }
      case "payroll-check": {
        const r = await P.checkPayRun(venue, String(b.id ?? ""), { payeCents: euros(b.paye), uscCents: euros(b.usc), employeePrsiCents: euros(b.eePrsi), employerPrsiCents: euros(b.erPrsi), netCents: euros(b.net) });
        const names: Record<string, string> = { payeCents: "PAYE", uscCents: "USC", employeePrsiCents: "employee PRSI", employerPrsiCents: "employer PRSI", netCents: "net pay" };
        return r.ok ? json({ message: "✓ Matches your payroll software: Complete payroll can now be approved" }) : json({ error: `Doesn't match yet: ${r.rows.filter((x) => Math.abs(x.diff) > 100).map((x) => `${names[x.figure]} out by €${(x.diff / 100).toFixed(2)}`).join(", ")}. Check each person's RPN figures.` }, 400);
      }
      case "payroll-approve": {
        const run = await P.approvePayRun(staff, venue, String(b.id ?? ""));
        return json({ message: `Approved: payslips emailed, €${(run.netCents / 100).toFixed(2)} net pay in the books` });
      }
      case "void-invoice":
        await L.voidInvoice(venue, String(b.id ?? ""));
        return json({ message: "Voided" });
      case "journal": {
        const lines = [0, 1, 2, 3].map((i) => ({ account: b[`a${i}`], amount: euros(b[`dr${i}`]) - euros(b[`cr${i}`]) })).filter((l) => l.account && l.amount);
        await L.addJournal(staff, venue, { date: b.date || today, memo: b.memo ?? "", lines, opening: b.opening === "on" });
        return json({ message: b.opening === "on" ? "Opening balances saved" : "Journal saved" });
      }
      case "delete-journal":
        await L.deleteJournal(venue, String(b.id ?? ""));
        return json({ message: "Removed" });
      case "payrun":
        await L.addPayrollRun(staff, venue, {
          provider: b.provider, periodStart: b.periodStart, periodEnd: b.periodEnd, payDate: b.payDate || b.periodEnd,
          grossCents: euros(b.gross), tipsCents: euros(b.tips), employerPrsiCents: euros(b.erPrsi), payeCents: euros(b.paye), uscCents: euros(b.usc), employeePrsiCents: euros(b.eePrsi), otherDeductionsCents: euros(b.other), netCents: euros(b.net),
        });
        return json({ message: "Pay run added to the books" });
      case "payruns-csv": {
        const runs = parsePayRunsCsv(String(b.csv ?? ""));
        if (!runs.length) return json({ error: "Paste the pay run totals" }, 400);
        for (const r of runs) await L.addPayrollRun(staff, venue, { provider: PAYROLL_DIRECTORY.some((p) => p.id === b.provider) ? b.provider : "bureau", ...r });
        return json({ message: `${runs.length} pay runs added to the books` });
      }
      case "lock":
        await L.setLockDate(venue, b.date || null);
        return json({ message: b.date ? `Locked up to ${b.date}` : "Unlocked" });
    }
    return json({ error: "Unknown action" }, 400);
  } catch (e) {
    return errorJson(e);
  }
}
