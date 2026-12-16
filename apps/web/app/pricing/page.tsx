import { DEFAULT_APP_FEE_BPS, ESSENTIALS, MODULES, PLAN_MODULES, SAAS_VAT_RATE, TRIAL_DAYS, VOLUME_DISCOUNTS, cleanModules } from "@round/core";
import type { Metadata } from "next";
import Link from "next/link";
import { PlanBuilder } from "@/components/PlanBuilder";

export const metadata: Metadata = { title: "Plans and pricing · Complete", description: "Build your plan: ordering, till, books, rota and payroll, stock, hotel, marketing. Pay monthly, cancel any time." };

/** Public pricing: build a plan from modules, see the price live, start the free trial with it. */
export default async function Pricing({ searchParams }: { searchParams: Promise<{ modules?: string }> }) {
  const sp = await searchParams;
  let initial: string[] = ["books"];
  try { if (sp.modules != null) initial = cleanModules(sp.modules); } catch { /* keep the default */ }
  return (
    <div className="page stack" style={{ maxWidth: 1000 }}>
      <Link href="/" className="label" style={{ textDecoration: "none" }}>Complete</Link>
      <div className="stack" style={{ gap: 6 }}>
        <h1 style={{ fontSize: 34, lineHeight: 1.1 }}>Build the plan your venue needs</h1>
        <p className="muted" style={{ margin: 0 }}>Start with Essentials, add only the modules you use, and change them any time from Settings. One price per venue, paid monthly.</p>
      </div>
      <PlanBuilder
        essentials={ESSENTIALS}
        modules={PLAN_MODULES.map((k) => ({ key: k, name: MODULES[k].name, priceCents: MODULES[k].priceCents, about: MODULES[k].about, kinds: "kinds" in MODULES[k] ? [...(MODULES[k] as { kinds: readonly string[] }).kinds] : undefined }))}
        discounts={VOLUME_DISCOUNTS.map((d) => ({ ...d }))}
        vatRate={SAAS_VAT_RATE}
        initial={initial}
        appFeePct={DEFAULT_APP_FEE_BPS / 100}
        trialDays={TRIAL_DAYS}
      />
      <section className="panel stack">
        <h3>Questions</h3>
        <p className="small" style={{ margin: 0 }}><b>How do guests pay?</b> Straight into your own myPOS or Revolut account. Complete never holds your money.</p>
        <p className="small" style={{ margin: 0 }}><b>Can I change modules later?</b> Yes, in Settings › Features. Your next monthly invoice follows what you have on.</p>
        <p className="small" style={{ margin: 0 }}><b>Where is my data?</b> In the EU, exportable and deletable, with a data processing agreement.</p>
      </section>
      <p className="small muted" style={{ margin: 0 }}><Link href="/terms">Terms of service</Link> · <Link href="/dpa">Data processing agreement</Link> · <Link href="/privacy">Guest privacy</Link></p>
    </div>
  );
}
