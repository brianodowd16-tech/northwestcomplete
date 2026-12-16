import { checkInvoicePayToken, COMPANY, formatEur } from "@round/core";
import { invoiceToPay } from "@round/db/membership";
import { notFound } from "next/navigation";
import { InvoicePay } from "@/components/InvoicePay";
import { sessionSecret } from "@/lib/server";

export const dynamic = "force-dynamic";
export const metadata = { title: "Pay invoice · Complete", robots: { index: false } };

/** Pay a Complete invoice by card. Reached only from the signed link in the invoice email. */
export default async function PayInvoice({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ s?: string; paid?: string; cancelled?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(id) || !checkInvoicePayToken(id, sp.s, sessionSecret())) notFound();
  const inv = await invoiceToPay(id);
  if (!inv) notFound();
  return (
    <div className="page stack" style={{ maxWidth: 520 }}>
      <span className="label">{COMPANY.name}</span>
      <h1 style={{ fontSize: 28 }}>Invoice {inv.number}</h1>
      <p className="muted" style={{ margin: 0 }}>{inv.venueName} · {inv.period}</p>
      <div className="panel stack">
        <div className="row" style={{ justifyContent: "space-between" }}><b>Total including VAT</b><b>{formatEur(inv.totalCents)}</b></div>
        {inv.status === "paid" ? <p style={{ margin: 0 }}>Paid. Thank you.</p>
          : inv.status === "void" ? <p style={{ margin: 0 }}>This invoice was cancelled. Nothing to pay.</p>
          : <>
              {sp.paid ? <p className="small" style={{ margin: 0 }}>Thanks: we're confirming your payment. This page updates once your card provider confirms it.</p> : null}
              {sp.cancelled ? <p className="small" style={{ margin: 0 }}>Payment cancelled. You can try again.</p> : null}
              <InvoicePay id={id} s={sp.s!} label={`Pay ${formatEur(inv.totalCents)} by card`} />
              <p className="small muted" style={{ margin: 0 }}>Paid to {COMPANY.name}'s own account. Card details go to the payment provider, never to us.</p>
            </>}
      </div>
    </div>
  );
}
