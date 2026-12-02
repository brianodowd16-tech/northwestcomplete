import { PAYROLL_DIRECTORY, localDate } from "@round/core";
import { integrationStatus } from "@round/db/integrations";
import type { Venue } from "@round/db/services";
import Link from "next/link";
import { ActionForm } from "@/components/ActionForm";

/** Other payroll software: what Complete sends each, and how their pay runs come into Books. */
export async function PayrollSoftware({ venue }: { venue: Venue }) {
  const slug = venue.slug, api = `/api/office/${slug}/books`, today = localDate(new Date(), venue.timezone);
  const st = await integrationStatus(venue);
  const connected = new Set<string>([(st.payroll?.config as { format?: string } | undefined)?.format ?? "", st.deel ? "deel" : "", st.bizimply ? "bizimply" : ""]);
  return (
    <section className="panel stack">
      <h3>Other payroll software</h3>
      <span className="muted small">Payroll is built into <Link href={`/office/${slug}/books?tab=payroll`}>Books</Link>. If you already use one of these, Complete sends it hours and pay from clock-ins, and you add each pay run&apos;s totals below so it&apos;s in your books.</span>
      <table><tbody>{PAYROLL_DIRECTORY.map((p) => (
        <tr key={p.id}><td><b>{p.name}</b><div className="muted small">Complete sends: {p.sends}</div></td><td className="small">{p.how}</td><td className="r">{connected.has(p.id) ? <span className="chip ok">Connected</span> : <Link className="small" href={p.id === "deel" || p.id === "bizimply" ? "#" : `/office/${slug}/payroll`}>{p.id === "deel" || p.id === "bizimply" ? "Below" : "Set up ›"}</Link>}</td></tr>
      ))}</tbody></table>
      <ActionForm endpoint={api} action="payrun" className="stack" okText="Added to Books" reset>
        <b>Add a pay run from that software</b>
        <div className="two">
          <label className="field">Software<select name="provider" defaultValue="brightpay">{PAYROLL_DIRECTORY.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
          <label className="field">Pay date<input name="payDate" type="date" defaultValue={today} /></label>
          <label className="field">Period from<input name="periodStart" type="date" required /></label>
          <label className="field">Period to<input name="periodEnd" type="date" required /></label>
          <label className="field">Gross pay (€)<input name="gross" inputMode="decimal" required /></label>
          <label className="field">Of which tips (€)<input name="tips" inputMode="decimal" /></label>
          <label className="field">PAYE (€)<input name="paye" inputMode="decimal" required /></label>
          <label className="field">USC (€)<input name="usc" inputMode="decimal" required /></label>
          <label className="field">Employee PRSI (€)<input name="eePrsi" inputMode="decimal" required /></label>
          <label className="field">Employer PRSI (€)<input name="erPrsi" inputMode="decimal" required /></label>
          <label className="field">Other deductions (€)<input name="other" inputMode="decimal" /></label>
          <label className="field">Net pay (€)<input name="net" inputMode="decimal" required /></label>
        </div>
        <button className="btn sm" style={{ alignSelf: "flex-start" }}>Add pay run</button>
      </ActionForm>
      <ActionForm endpoint={api} action="payruns-csv" className="stack" okText="Added to Books" reset>
        <b>Or paste many pay runs at once (from a payroll bureau)</b>
        <span className="muted small">One row per run, amounts in cents, columns: period_start, period_end, pay_date, gross_cents, paye_cents, usc_cents, employee_prsi_cents, other_deductions_cents, net_cents, employer_prsi_cents (tips_cents optional). Totals only: no names or PPS numbers. A run for a period already in Books replaces it. Negative PAYE or USC (a refund week) is fine.</span>
        <input type="hidden" name="provider" value="bureau" />
        <textarea name="csv" rows={5} required placeholder="period_start,period_end,pay_date,gross_cents,…" />
        <button className="btn sm" style={{ alignSelf: "flex-start" }}>Add pay runs</button>
      </ActionForm>
    </section>
  );
}
