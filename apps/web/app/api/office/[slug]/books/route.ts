import { journalCsv, localDate } from "@round/core";
import { addBill, deleteBill, fileVatReturn, markBillPaid, venueJournals } from "@round/db/books";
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

/** { action: bill | paid | delete | file-vat, ... } */
export async function POST(req: Request, ctx: { params: Promise<{ slug: string }> }) {
  try {
    const m = await managerFor((await ctx.params).slug);
    if (m instanceof Response) return m;
    const b = (await req.json()) as Record<string, string>;
    const today = localDate(new Date(), m.venue.timezone);
    switch (b.action) {
      case "bill":
        await addBill(m.staff, m.venue, { date: b.date || today, supplier: b.supplier, account: b.account, net: Math.round(Number(String(b.net ?? "").replace(",", ".")) * 100), vatRate: Number(b.vatRate), paid: b.paid === "on", note: b.note });
        return json({ message: "Bill added" });
      case "paid":
        await markBillPaid(m.venue, String(b.id ?? ""), today);
        return json({ message: "Marked paid" });
      case "delete":
        await deleteBill(m.venue, String(b.id ?? ""));
        return json({ message: "Removed" });
      case "file-vat": {
        const f = await fileVatReturn(m.staff, m.venue, String(b.date ?? today));
        return json({ message: f.T3 ? `Marked as filed: €${f.T3} to pay` : `Marked as filed: €${f.T4} to reclaim` });
      }
    }
    return json({ error: "Unknown action" }, 400);
  } catch (e) {
    return errorJson(e);
  }
}
