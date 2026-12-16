import { cleanModules, quote } from "@round/core";
import type { Metadata } from "next";
import Link from "next/link";
import { BusinessSignup } from "@/components/BusinessSignup";

export const metadata: Metadata = { title: "Start your free trial · Complete" };

export default async function Start({ searchParams }: { searchParams: Promise<{ modules?: string; kind?: string; venues?: string }> }) {
  const sp = await searchParams;
  let q: ReturnType<typeof quote> | null = null;
  try { q = sp.modules != null ? quote({ modules: cleanModules(sp.modules), venues: Math.max(1, Math.min(500, Math.floor(Number(sp.venues) || 1))) }) : null; } catch { q = null; }
  const eur = (c: number) => (c / 100).toLocaleString("en-IE", { style: "currency", currency: "EUR" });
  return (
    <div className="page stack" style={{ maxWidth: 560 }}>
      <Link href="/" className="label" style={{ textDecoration: "none" }}>
        Complete
      </Link>
      <div className="stack" style={{ gap: 6 }}>
        <h1 style={{ fontSize: 32 }}>Table ordering and loyalty for your venue</h1>
        <p className="muted" style={{ margin: 0 }}>
          Set up in minutes. Free for 30 days, no card needed. Guests pay you straight into your own myPOS account.
        </p>
      </div>
      {q && (
        <section className="panel stack" style={{ gap: 4 }}>
          <b>Your plan</b>
          <span className="small">{q.lines.map((l) => l.name).join(" · ")}</span>
          <span className="small">{q.venues > 1 ? `${q.venues} venues: ${eur(q.monthlyExVatCents)} a month + VAT (${eur(q.perVenueBilledCents)} each${q.discountPct ? `, ${q.discountPct}% off` : ""}). This sign-up creates your first venue; add the others from Settings once you're in.` : `${eur(q.monthlyExVatCents)} a month + VAT`} after the free trial, plus 1% of app payments. <Link href={`/pricing?modules=${q.modules.join(",")}`}>Change</Link></span>
        </section>
      )}
      <BusinessSignup modules={q ? q.modules.join(",") : undefined} kind={sp.kind} venues={q?.venues} />
      <ul className="muted small" style={{ margin: 0, paddingLeft: 18 }}>
        <li>Your venue starts in test mode. Try ordering yourself before guests do.</li>
        <li>After the trial: {q ? eur(q.perVenueBilledCents) : "€99"} a month per venue + VAT, plus 1% of app payments. Cancel any time. <Link href="/pricing">See plans</Link></li>
        <li>Your data stays in the EU.</li>
      </ul>
    </div>
  );
}
