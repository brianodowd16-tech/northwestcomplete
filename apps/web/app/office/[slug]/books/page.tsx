import { BILL_CATEGORIES, CHART, balanceSheet, localDate, profitAndLoss, vatPeriod } from "@round/core";
import { accountName, recentBills, vatReturn, venueJournals } from "@round/db/books";
import Link from "next/link";
import { ActionButton } from "@/components/ActionButton";
import { ActionForm } from "@/components/ActionForm";
import { eur } from "@/components/format";
import { StaffNav } from "@/components/StaffNav";
import { VenueTheme } from "@/components/VenueTheme";
import { requireStaffFor } from "@/lib/server";

export const dynamic = "force-dynamic";

/** Complete Books: the venue's accounts, kept by the app. The only thing typed in is a bill from outside it. */
export default async function Books({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ p?: string }> }) {
  const { slug } = await params;
  const { staff, venue } = await requireStaffFor(slug, { admin: true });
  const today = localDate(new Date(), venue.timezone);
  const [y, mo] = today.split("-").map(Number);
  const pad = (n: number) => String(n).padStart(2, "0");
  const monthEnd = (yy: number, mm: number) => `${yy}-${pad(mm)}-${pad(new Date(Date.UTC(yy, mm, 0)).getUTCDate())}`;
  const vp = vatPeriod(today);
  const ly = mo === 1 ? y - 1 : y, lm = mo === 1 ? 12 : mo - 1;
  const ranges: Record<string, [string, string, string]> = {
    month: ["This month", `${y}-${pad(mo)}-01`, today],
    last: ["Last month", `${ly}-${pad(lm)}-01`, monthEnd(ly, lm)],
    vat: [`VAT period ${vp.label}`, vp.from, today < vp.to ? today : vp.to],
    year: [`${y} so far`, `${y}-01-01`, today],
  };
  const key = (await searchParams).p ?? "month";
  const [label, from, to] = ranges[key] ?? ranges.month;
  const js = await venueJournals(venue, from, to);
  const pl = profitAndLoss(js);
  const bs = balanceSheet(await venueJournals(venue, localDate(venue.createdAt, venue.timezone), to));
  const vat = await vatReturn(venue, today);
  const bills = await recentBills(venue);
  const api = `/api/office/${slug}/books`;
  const unpaid = bills.filter((b) => !b.paidAt);
  return (
    <div className="page stack" style={{ maxWidth: 900 }}>
      <VenueTheme color={venue.brandColor} />
      <div>
        <div className="label">{venue.name}</div>
        <StaffNav setup={venue.status === "setup"} slug={slug} current="books" admin={staff.role === "admin"} />
        <div className="row wrap"><h1 style={{ fontSize: 28 }}>Books</h1><a className="btn sm ghost" href={`${api}?from=${from}&to=${to}`}>Download for your accountant</a></div>
        <p className="muted small" style={{ margin: 0 }}>Kept for you from every sale, refund, tip, delivery, waste, wage and payout in Complete. You only add bills that don&apos;t come through the app.</p>
      </div>

      <nav className="row wrap" style={{ justifyContent: "flex-start", gap: 6 }}>
        {Object.entries(ranges).map(([k, [l]]) => <Link key={k} href={`?p=${k}`} className={`btn sm ${k === key ? "" : "ghost"}`}>{l}</Link>)}
      </nav>

      <section className="stats3">
        <div className="stat"><b className="num">{eur(pl.income)}</b><span>sales after VAT and credit</span></div>
        <div className="stat"><b className="num">{eur(pl.profit)}</b><span>{pl.profit >= 0 ? "profit" : "loss"}</span></div>
        <div className="stat"><b className="num">{pl.grossMarginPct}%</b><span>gross margin</span></div>
      </section>

      <section className="panel">
        <h3>Profit and loss · {label}</h3>
        <table><tbody>
          {pl.rows.filter((r) => r.type === "income").map((r) => <tr key={r.account}><td>{r.name}</td><td className="r num">{eur(r.cents)}</td></tr>)}
          {pl.rows.filter((r) => r.account === "5000" || r.account === "5100").map((r) => <tr key={r.account}><td>{r.name}</td><td className="r num">−{eur(r.cents)}</td></tr>)}
          <tr><td><b>Gross profit</b></td><td className="r num"><b>{eur(pl.grossProfit)}</b></td></tr>
          {pl.rows.filter((r) => r.type === "expense" && r.account !== "5000" && r.account !== "5100").map((r) => <tr key={r.account}><td>{r.name}</td><td className="r num">−{eur(r.cents)}</td></tr>)}
          <tr><td><b>{pl.profit >= 0 ? "Profit" : "Loss"}</b></td><td className="r num"><b>{eur(pl.profit)}</b></td></tr>
        </tbody></table>
        <span className="muted small">Wages are gross pay from clock-ins; employer PRSI comes from your payroll software.</span>
      </section>

      <section className="panel stack">
        <div className="row wrap"><h3>VAT return (VAT3) · {vat.period.label}</h3>{vat.filed ? <span className="chip ok">Filed {vat.filed.at.toLocaleDateString("en-IE")}</span> : <span className="chip warn">Due by {new Date(vat.period.dueBy).toLocaleDateString("en-IE", { day: "numeric", month: "short" })}</span>}</div>
        <table><tbody>
          <tr><td>T1 VAT on sales</td><td className="r num">€{vat.figures.T1.toLocaleString("en-IE")}</td></tr>
          <tr><td>T2 VAT on purchases</td><td className="r num">€{vat.figures.T2.toLocaleString("en-IE")}</td></tr>
          <tr><td><b>{vat.figures.T3 ? "T3 to pay" : "T4 to reclaim"}</b></td><td className="r num"><b>€{(vat.figures.T3 || vat.figures.T4).toLocaleString("en-IE")}</b></td></tr>
        </tbody></table>
        {vat.changedSinceFiled && <div className="notice">Something changed in this period since it was filed (a late refund or bill). It falls into your next return.</div>}
        <span className="muted small">Type these into your VAT3 on ROS (revenue.ie), then mark it filed here: the period locks so the figures can&apos;t drift.</span>
        {!vat.filed && <ActionButton url={api} body={{ action: "file-vat", date: today }} label="Mark as filed on ROS" confirmText={`Mark the ${vat.period.label} VAT return as filed?`} />}
      </section>

      <section className="panel stack">
        <h3>Bills from outside the app</h3>
        <ActionForm endpoint={api} action="bill" className="stack" okText="Bill added" reset>
          <div className="two">
            <label className="field">From<input name="supplier" required maxLength={80} placeholder="ESB, landlord, IMRO…" /></label>
            <label className="field">For<select name="account" required>{BILL_CATEGORIES.map((a) => <option key={a} value={a}>{CHART[a].name}</option>)}</select></label>
            <label className="field">Amount before VAT (€)<input name="net" inputMode="decimal" required placeholder="0.00" /></label>
            <label className="field">VAT<select name="vatRate" defaultValue="23"><option value="23">23%</option><option value="13.5">13.5%</option><option value="9">9%</option><option value="0">None</option></select></label>
            <label className="field">Date<input name="date" type="date" defaultValue={today} /></label>
            <label className="toggle small" style={{ alignSelf: "end" }}><input type="checkbox" name="paid" /> Already paid</label>
          </div>
          <button className="btn sm" style={{ alignSelf: "flex-start" }}>Add bill</button>
        </ActionForm>
        {bills.length > 0 && (
          <table><tbody>{bills.slice(0, 30).map((b) => (
            <tr key={b.id}>
              <td className="small">{b.date}</td>
              <td><b>{b.supplier}</b> <span className="muted small">{accountName(b.account)}</span></td>
              <td className="r num">{eur(b.netCents + b.vatCents)}</td>
              <td className="r">{b.paidAt ? <span className="chip ok">Paid</span> : <ActionButton url={api} body={{ action: "paid", id: b.id }} label="Paid" ghost />}</td>
            </tr>
          ))}</tbody></table>
        )}
        {unpaid.length > 0 && <span className="muted small">{unpaid.length} unpaid: {eur(unpaid.reduce((s, b) => s + b.netCents + b.vatCents, 0))}</span>}
      </section>

      <section className="panel">
        <h3>What you own and owe · at {to}</h3>
        <div className="two">
          <table><tbody>{bs.assets.map((r) => <tr key={r.account}><td>{r.name}</td><td className="r num">{eur(r.cents)}</td></tr>)}<tr><td><b>Total</b></td><td className="r num"><b>{eur(bs.totalAssets)}</b></td></tr></tbody></table>
          <table><tbody>{bs.liabilities.map((r) => <tr key={r.account}><td>{r.name}</td><td className="r num">{eur(r.cents)}</td></tr>)}<tr><td><b>Total</b></td><td className="r num"><b>{eur(bs.totalLiabilities)}</b></td></tr></tbody></table>
        </div>
        <span className="muted small">Net: {eur(bs.equity)}, which is your profit since you started on Complete (add your opening balances in the accountant&apos;s copy).</span>
      </section>
    </div>
  );
}
