import { BANKS, journalCsv, localDate, parseStatement, type BankKind } from "@round/core";
import { addBill, deleteBill, fileVatReturn, markBillPaid, venueJournals } from "@round/db/books";
import * as L from "@round/db/ledger";
import { managerFor } from "@/lib/office";
import { errorJson, json } from "@/lib/server";

/** The journals for a date range as CSV, for the accountant. */
export async function GET(req: Request, ctx: { params: Promise<{ slug: string }> }) {
  const m = await managerFor((await ctx.params).slug);
  if (m instanceof Response) return m;
  const q = new URL(req.url).searchParams, from = q.get("from") ?? "", to = q.get("to") ?? "";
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
        await addBill(staff, venue, { date: b.date || today, supplier: b.supplier, account: b.account, net: euros(b.net), vatRate: Number(b.vatRate), paid: b.paid === "on", note: b.note });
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
        const inv = await L.createInvoice(staff, venue, { customer: b.customer, email: b.email, date: b.date || today, dueDays: Number(b.dueDays || 14), lines });
        return json({ message: `${inv.number} ${inv.email ? "sent" : "created"}` });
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
      case "lock":
        await L.setLockDate(venue, b.date || null);
        return json({ message: b.date ? `Locked up to ${b.date}` : "Unlocked" });
    }
    return json({ error: "Unknown action" }, 400);
  } catch (e) {
    return errorJson(e);
  }
}
