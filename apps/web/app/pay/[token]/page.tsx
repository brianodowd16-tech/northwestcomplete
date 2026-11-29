import { invoiceTotals } from "@round/core";
import { invoiceByToken } from "@round/db/ledger";
import { notFound } from "next/navigation";
import { eur } from "@/components/format";
import { PayInvoice } from "@/components/PayInvoice";

export const dynamic = "force-dynamic";

/** A venue's invoice, for the customer to see and pay online. */
export default async function Pay({ params }: { params: Promise<{ token: string }> }) {
  const row = await invoiceByToken((await params).token);
  if (!row) notFound();
  const { i, v } = row;
  const tot = invoiceTotals(i.lines);
  return (
    <div className="page stack" style={{ maxWidth: 520 }}>
      <span className="label">{v.name}</span>
      <h1 style={{ fontSize: 26 }}>Invoice {i.number}</h1>
      <span className="muted small">To {i.customer} · {i.date} · due {i.dueDate}{v.vatNumber ? ` · VAT ${v.vatNumber}` : ""}</span>
      <section className="panel">
        <table><tbody>
          {i.lines.map((l, n) => <tr key={n}><td>{l.description}<div className="muted small">VAT {l.vatRate}%</div></td><td className="r num">{eur(l.netCents)}</td></tr>)}
          <tr><td className="muted">VAT</td><td className="r num">{eur(tot.vatCents)}</td></tr>
          <tr><td><b>Total</b></td><td className="r num"><b>{eur(tot.totalCents)}</b></td></tr>
        </tbody></table>
      </section>
      {i.status === "paid" ? <div className="notice">Paid. Thank you!</div> : i.status === "sent" ? <PayInvoice token={(await params).token} label={`Pay ${eur(tot.totalCents)} by card`} /> : <div className="notice">This invoice is no longer open.</div>}
    </div>
  );
}
