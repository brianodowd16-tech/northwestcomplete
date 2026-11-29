import { BANKS, BILL_CATEGORIES, CHART, PAYROLL_DIRECTORY, accountLedger, aged, balanceSheet, budgetVsActual, cashForecast, localDate, profitAndLoss, trialBalanceRows, vatPeriod, type Account, type BankKind } from "@round/core";
import * as P from "@round/db/payroll";
import * as S from "@round/db/spending";
import { ReceiptReader } from "@/components/ReceiptReader";
import { accountName, recentBills, vatReturn, venueJournals } from "@round/db/books";
import * as L from "@round/db/ledger";
import { integrationStatus } from "@round/db/integrations";
import Link from "next/link";
import { ActionButton } from "@/components/ActionButton";
import { ActionForm } from "@/components/ActionForm";
import { eur } from "@/components/format";
import { StaffNav } from "@/components/StaffNav";
import { VenueTheme } from "@/components/VenueTheme";
import { requireStaffFor } from "@/lib/server";

export const dynamic = "force-dynamic";

const TABS = [["overview", "Overview"], ["bank", "Bank"], ["invoices", "Sales"], ["bills", "Bills"], ["payroll", "Payroll"], ["contacts", "Contacts"], ["reports", "Reports"]] as const;
const VAT_OPTS = (d = "23") => <><option value="23">23%</option><option value="13.5">13.5%</option><option value="9">9%</option><option value="0">None</option></>;
const pad = (n: number) => String(n).padStart(2, "0");

/** Complete Books: the venue's accounts, kept by the app. */
export default async function Books({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ p?: string; tab?: string; acct?: string }> }) {
  const { slug } = await params;
  const sp = await searchParams;
  const { staff, venue } = await requireStaffFor(slug, { admin: true });
  const tab = TABS.some(([k]) => k === sp.tab) ? sp.tab! : "overview";
  const today = localDate(new Date(), venue.timezone);
  const [y, mo] = today.split("-").map(Number);
  const monthEnd = (yy: number, mm: number) => `${yy}-${pad(mm)}-${pad(new Date(Date.UTC(yy, mm, 0)).getUTCDate())}`;
  const vp = vatPeriod(today);
  const ly = mo === 1 ? y - 1 : y, lm = mo === 1 ? 12 : mo - 1;
  const ranges: Record<string, [string, string, string]> = {
    month: ["This month", `${y}-${pad(mo)}-01`, today],
    last: ["Last month", `${ly}-${pad(lm)}-01`, monthEnd(ly, lm)],
    vat: [`VAT period ${vp.label}`, vp.from, today < vp.to ? today : vp.to],
    year: [`${y} so far`, `${y}-01-01`, today],
  };
  const key = sp.p && ranges[sp.p] ? sp.p : "month";
  const [label, from, to] = ranges[key];
  const api = `/api/office/${slug}/books`;
  const href = (t: string, extra = "") => `?tab=${t}&p=${key}${extra}`;
  const start = localDate(venue.createdAt, venue.timezone) < `${y - 1}-01-01` ? localDate(venue.createdAt, venue.timezone) : `${y - 1}-01-01`;

  let body: React.ReactNode = null;
  if (tab === "overview") {
    const js = await venueJournals(venue, from, to);
    const pl = profitAndLoss(js);
    // the same length of time just before, for comparison
    const lenDays = Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);
    const pTo = new Date(Date.parse(from) - 86_400_000).toISOString().slice(0, 10), pFrom = new Date(Date.parse(pTo) - lenDays * 86_400_000).toISOString().slice(0, 10);
    const prev = profitAndLoss(await venueJournals(venue, pFrom, pTo));
    const pv = (a: string) => prev.rows.find((r) => r.account === a)?.cents ?? 0;
    const vat = await vatReturn(venue, today);
    const review = await L.bankReview(venue);
    const items = await L.openItems(venue);
    const months = Math.max(1, Math.round((Date.parse(to) - Date.parse(from)) / (30.4 * 86_400_000)));
    const bud = budgetVsActual(pl.rows, await L.budgets(venue), months);
    const bv = (a: string) => bud.find((x) => x.account === a);
    const depts = await L.departments(venue, from, to);
    const units = await S.costsByUnit(venue, from, to);
    const bsNow = balanceSheet(await venueJournals(venue, start, today));
    const banks = bsNow.assets.filter((r) => r.account.startsWith("102")).reduce((s2, r) => s2 + r.cents, 0);
    const cash = cashForecast(banks, items.receivable.map((r) => ({ date: r.date, cents: r.outstandingCents })), items.payable.map((r) => ({ date: r.date, cents: r.outstandingCents })), today);
    body = (
      <>
        <section className="stats3">
          <div className="stat"><b className="num">{eur(pl.income)}</b><span>sales after VAT and credit</span></div>
          <div className="stat"><b className="num">{eur(pl.profit)}</b><span>{pl.profit >= 0 ? "profit" : "loss"} (before {eur(prev.profit)})</span></div>
          <div className="stat"><b className="num">{pl.grossMarginPct}%</b><span>gross margin</span></div>
        </section>
        <section className="row wrap" style={{ justifyContent: "flex-start", gap: 6 }}>
          {review.open.length > 0 && <Link className="chip warn" href={href("bank")}>{review.open.length} bank lines to check</Link>}
          {items.receivable.length > 0 && <Link className="chip plain" href={href("invoices")}>{eur(items.receivable.reduce((s, i) => s + i.outstandingCents, 0))} owed to you</Link>}
          {items.payable.length > 0 && <Link className="chip plain" href={href("bills")}>{eur(items.payable.reduce((s, i) => s + i.outstandingCents, 0))} of bills to pay</Link>}
          <span className="chip plain">Cash in 30 days: {eur(cash.endCents)} ({eur(cash.todayCents)} now, +{eur(cash.inCents)} in, −{eur(cash.outCents)} out)</span>
          {!vat.filed && <Link className="chip plain" href={href("reports")}>VAT3 due {new Date(vat.period.dueBy).toLocaleDateString("en-IE", { day: "numeric", month: "short" })}: €{(vat.figures.T3 || vat.figures.T4).toLocaleString("en-IE")} {vat.figures.T3 ? "to pay" : "back"}</Link>}
        </section>
        <section className="panel">
          <h3>Profit and loss · {label}</h3>
          <table><thead><tr><th></th><th className="r">{label}</th><th className="r muted">Before</th><th className="r muted">Budget</th></tr></thead><tbody>
            {pl.rows.filter((r) => r.type === "income").map((r) => <tr key={r.account}><td>{r.name}</td><td className="r num">{eur(r.cents)}</td><td className="r num muted">{eur(pv(r.account))}</td><td className="r num muted">{bv(r.account)?.budget ? eur(bv(r.account)!.budget) : ""}</td></tr>)}
            {pl.rows.filter((r) => r.account === "5000" || r.account === "5100").map((r) => <tr key={r.account}><td>{r.name}</td><td className="r num">−{eur(r.cents)}</td><td className="r num muted">−{eur(pv(r.account))}</td><td className="r num muted">{bv(r.account)?.budget ? `−${eur(bv(r.account)!.budget)}` : ""}</td></tr>)}
            <tr><td><b>Gross profit</b></td><td className="r num"><b>{eur(pl.grossProfit)}</b></td><td className="r num muted">{eur(prev.grossProfit)}</td><td></td></tr>
            {pl.rows.filter((r) => r.type === "expense" && r.account !== "5000" && r.account !== "5100").map((r) => <tr key={r.account}><td><Link href={href("reports", `&acct=${r.account}`)}>{r.name}</Link></td><td className="r num">−{eur(r.cents)}</td><td className="r num muted">−{eur(pv(r.account))}</td><td className="r num muted">{bv(r.account)?.budget ? `−${eur(bv(r.account)!.budget)}` : ""}</td></tr>)}
            <tr><td><b>{pl.profit >= 0 ? "Profit" : "Loss"}</b></td><td className="r num"><b>{eur(pl.profit)}</b></td><td className="r num muted">{eur(prev.profit)}</td><td></td></tr>
          </tbody></table>
        </section>
        <section className="panel">
          <h3>By department · {label}</h3>
          <table><thead><tr><th></th><th className="r">Sales (ex VAT)</th><th className="r">Cost of sales</th><th className="r">Margin</th></tr></thead><tbody>
            {depts.map((d) => <tr key={d.dept}><td>{{ bar: "Bar", kitchen: "Kitchen", other: "Other (songs, deposits, rooms)" }[d.dept]}</td><td className="r num">{eur(d.sales)}</td><td className="r num">{eur(d.cost)}</td><td className="r num">{d.sales ? `${d.margin}%` : "–"}</td></tr>)}
          </tbody></table>
          <span className="muted small">Cost of sales comes from recipes; items without a recipe show full margin.</span>
        </section>
        {units.some((u) => u.cents) && (
          <section className="panel">
            <h3>Costs by business unit · {label}</h3>
            <table><tbody>{units.filter((u) => u.cents).map((u) => <tr key={u.unit}><td>{u.unit}</td><td className="r num">{eur(u.cents)}</td></tr>)}</tbody></table>
            <span className="muted small">From digital receipts, receipt photos and bank lines tracked to a unit.</span>
          </section>
        )}
      </>
    );
  } else if (tab === "bank") {
    const r = await L.bankReview(venue);
    const st = await integrationStatus(venue);
    const accounts = (Object.keys(CHART) as Account[]).filter((a) => CHART[a].type === "expense" || CHART[a].type === "income" || a === "1100" || a === "1110" || a === "1120" || a === "2200" || a === "3000");
    body = (
      <>
        <section className="panel stack">
          <h3>Bank accounts</h3>
          <table><tbody>{(Object.keys(BANKS) as BankKind[]).map((k) => {
            const a = r.accounts.find((x) => x.kind === k);
            return (
              <tr key={k}>
                <td><b>{BANKS[k].name}</b><div className="muted small">{BANKS[k].feed === "api" ? (st.revolut_business ? "Daily feed from Revolut Business" : "Connect in Integrations for a daily feed, or upload statements") : "Upload a statement (CSV or camt.053)"}</div></td>
                <td className="r num">{a ? eur(a.statementCents) : "–"}</td>
                <td className="r">{a ? (a.open ? <span className="chip warn">{a.open} to check</span> : <span className="chip ok">Reconciled</span>) : <ActionButton url={api} body={{ action: "bank-add", kind: k }} label="Add" ghost />}</td>
              </tr>
            );
          })}</tbody></table>
          <ActionForm endpoint={api} action="statement" className="row wrap" okText="Imported" reset>
            <select name="kind" defaultValue="mypos">{(Object.keys(BANKS) as BankKind[]).map((k) => <option key={k} value={k}>{BANKS[k].name}</option>)}</select>
            <input type="file" name="file" accept=".csv,.xml,.txt" required />
            <button className="btn sm">Upload statement</button>
          </ActionForm>
          <span className="muted small">Lines that match a card payout, a bill, an invoice, wages, Revenue or a transfer between your accounts are reconciled automatically, and so are lines your rules cover. The same statement twice adds nothing.</span>
        </section>
        <section className="panel stack">
          <h3>To check ({r.open.length})</h3>
          {r.open.length === 0 ? <span className="muted small">All reconciled.</span> : r.open.map((l) => (
            <div key={l.id} className="card stack" style={{ gap: 6 }}>
              <div className="row"><span><b>{l.description || "No description"}</b> <span className="muted small">{l.date} · {l.account.name}</span></span><b className="num">{eur(l.amountCents)}</b></div>
              {l.suggestion && <div className="row" style={{ justifyContent: "flex-start", gap: 6 }}><span className="small">Looks like: {l.suggestion.label}</span><ActionButton url={api} body={{ action: "match", id: l.id, ref: l.suggestion.ref }} label="OK" /></div>}
              {l.amountCents < 0 && !l.suggestion && <ReceiptReader endpoint={api} lineId={l.id} units={S.unitsOf(venue)} label="📷 Receipt for this payment" />}
              <ActionForm endpoint={api} action="categorise" className="row wrap" okText="Reconciled">
                <input type="hidden" name="id" value={l.id} />
                <select name="account" required defaultValue={l.amountCents < 0 ? "6900" : "4800"}>{accounts.map((a) => <option key={a} value={a}>{CHART[a].name}</option>)}</select>
                <select name="vatRate" defaultValue="0">{VAT_OPTS()}</select>
                <label className="toggle small"><input type="checkbox" name="remember" /> Always</label>
                <button className="btn sm ghost">File it</button>
              </ActionForm>
            </div>
          ))}
        </section>
        {r.done.length > 0 && (
          <section className="panel">
            <h3>Recently reconciled</h3>
            <table><tbody>{r.done.map((l) => <tr key={l.id}><td className="small">{l.date}</td><td>{l.description} <span className="muted small">{l.account?.name} · {String(l.matchRef ?? "").split(":")[0]}</span></td><td className="r num">{eur(l.amountCents)}</td><td className="r">{l.status === "reconciled" && <ActionButton url={api} body={{ action: "unreconcile", id: l.id }} label="Undo" ghost />}</td></tr>)}</tbody></table>
          </section>
        )}
      </>
    );
  } else if (tab === "invoices") {
    const invs = await L.invoices(venue);
    const ag = aged((await L.openItems(venue)).receivable, today);
    body = (
      <>
        <ActionForm endpoint={api} action="invoice" className="panel stack" okText="Invoice created" reset>
          <h3>New invoice, quote or credit note</h3>
          <span className="muted small">For functions, wedding balances and company accounts. Invoices are emailed with a pay-online link and your VAT number, chased politely when overdue, and marked paid when the money arrives (online or in the bank).</span>
          <div className="two">
            <label className="field">Type<select name="kind" defaultValue="invoice"><option value="invoice">Invoice</option><option value="quote">Quote</option><option value="credit">Credit note</option></select></label>
            <label className="field">Repeat<select name="repeat" defaultValue=""><option value="">Just once</option><option value="1">Every month</option><option value="3">Every 3 months</option><option value="12">Every year</option></select></label>
            <label className="field">To<input name="customer" required maxLength={100} placeholder="Byrne wedding" /></label>
            <label className="field">Email (optional)<input name="email" type="email" maxLength={200} /></label>
            <label className="field">Date<input name="date" type="date" defaultValue={today} /></label>
            <label className="field">Due in (days)<input name="dueDays" type="number" min={0} max={120} defaultValue={14} /></label>
          </div>
          {[0, 1, 2].map((i) => (
            <div key={i} className="row" style={{ gap: 6 }}>
              <input name={`d${i}`} placeholder={i === 0 ? "Wedding dinner, 120 guests" : "Another line (optional)"} required={i === 0} style={{ flex: 3, minWidth: 0 }} />
              <input name={`n${i}`} inputMode="decimal" placeholder="€ before VAT" required={i === 0} style={{ flex: 1, minWidth: 0 }} />
              <select name={`v${i}`} defaultValue="9">{VAT_OPTS()}</select>
            </div>
          ))}
          <button className="btn sm" style={{ alignSelf: "flex-start" }}>Create invoice</button>
        </ActionForm>
        <section className="panel">
          <h3>Invoices</h3>
          {invs.length === 0 ? <span className="muted small">None yet.</span> : <table><tbody>{invs.map((i) => <tr key={i.id}><td className="small">{i.number}</td><td><b>{i.customer}</b> <span className="muted small">{i.date} · due {i.dueDate}</span></td><td className="r num">{eur(i.totalCents)}</td><td className="r">{i.kind === "quote" ? (i.status === "sent" ? <ActionButton url={api} body={{ action: "accept-quote", id: i.id }} label="Accepted: invoice it" /> : <span className="chip plain">{i.status === "accepted" ? "Invoiced" : i.status}</span>) : i.kind === "credit" ? <span className="chip plain">Credit</span> : i.status === "sent" ? <span className="row" style={{ gap: 6, justifyContent: "flex-end" }}><span className="chip warn">Unpaid{i.repeatMonths ? " · repeats" : ""}</span>{i.payToken && <a className="small" href={`/pay/${i.payToken}`} target="_blank" rel="noreferrer">Pay link</a>}<ActionButton url={api} body={{ action: "void-invoice", id: i.id }} label="Void" ghost confirmText={`Void ${i.number}?`} /></span> : <span className={`chip ${i.status === "paid" ? "ok" : "plain"}`}>{i.status === "paid" ? "Paid" : "Void"}</span>}</td></tr>)}</tbody></table>}
          {ag.total > 0 && <span className="muted small">Owed to you: {eur(ag.total)} · overdue 31–60 days {eur(ag.buckets.d60)} · 61–90 {eur(ag.buckets.d90)} · over 90 {eur(ag.buckets.older)}</span>}
        </section>
      </>
    );
  } else if (tab === "bills") {
    const bills = await recentBills(venue);
    const ag = aged((await L.openItems(venue)).payable, today);
    const team = (await P.employees(venue)).map((e) => ({ id: e.id, name: e.name }));
    const spenders = await S.spendLinks(venue);
    const digital = await S.digitalReceipts(venue);
    body = (
      <>
        <ActionForm endpoint={api} action="bill" className="panel stack" okText="Bill added" reset>
          <h3>Add a bill</h3>
          <ReceiptReader endpoint={api} staff={team} units={S.unitsOf(venue)} />
          <span className="muted small">Only bills that don&apos;t come through Complete (stock deliveries, wages and Complete&apos;s own invoice are already in). Paying it from the bank reconciles it.</span>
          <div className="two">
            <label className="field">From<input name="supplier" required maxLength={80} placeholder="ESB, landlord, IMRO…" /></label>
            <label className="field">For<select name="account" required>{BILL_CATEGORIES.map((a) => <option key={a} value={a}>{CHART[a].name}</option>)}</select></label>
            <label className="field">Amount before VAT (€)<input name="net" inputMode="decimal" required placeholder="0.00" /></label>
            <label className="field">VAT<select name="vatRate" defaultValue="23">{VAT_OPTS()}</select></label>
            <label className="field">Date<input name="date" type="date" defaultValue={today} /></label>
            <label className="field">Paid by<select name="claimStaffId" defaultValue=""><option value="">The business</option>{team.map((m) => <option key={m.id} value={m.id}>{m.name} (expense claim)</option>)}</select></label>
            <label className="field">If equipment: lasts (years)<input name="lifeYears" type="number" min={1} max={50} placeholder="5" /></label>
            <label className="toggle small" style={{ alignSelf: "end" }}><input type="checkbox" name="paid" /> Already paid (not through a bank account here)</label>
          </div>
          <button className="btn sm" style={{ alignSelf: "flex-start" }}>Add bill</button>
        </ActionForm>
        <section className="panel stack">
          <h3>Business spending</h3>
          <span className="muted small">People who buy for the business at other venues on Complete: when they tick &ldquo;Business purchase&rdquo; at checkout, the seller&apos;s VAT receipt comes straight in here (no photo), classified, tracked to a business unit, and matched to the card payment in the bank. Meals, drinks and hotel stays go in at full cost: Irish VAT law doesn&apos;t allow VAT back on them.</span>
          {spenders.filter((x) => x.active).length > 0 && <table><tbody>{spenders.filter((x) => x.active).map((x) => <tr key={x.id}><td><b>{x.label}</b> <span className="muted small">{x.person?.phone} · {x.paidWith === "own_money" ? "own money (repaid as a claim)" : "company card"}{x.defaultUnit ? ` · ${x.defaultUnit}` : ""}</span></td><td className="r"><ActionButton url={api} body={{ action: "spender-remove", id: x.id }} label="Remove" ghost /></td></tr>)}</tbody></table>}
          <ActionForm endpoint={api} action="spender" className="row wrap" okText="Linked" reset>
            <input name="contact" required placeholder="Their mobile or email on Complete" style={{ flex: 2, minWidth: 0 }} />
            <input name="label" placeholder="Name (optional)" style={{ flex: 1, minWidth: 0 }} />
            <select name="paidWith" defaultValue="company_card"><option value="company_card">Company card</option><option value="own_money">Own money</option></select>
            <select name="staffId" defaultValue=""><option value="">Team member (for own money)</option>{team.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select>
            <select name="unit" defaultValue=""><option value="">Default unit</option>{S.unitsOf(venue).map((u) => <option key={u} value={u}>{u}</option>)}</select>
            <button className="btn sm">Link</button>
          </ActionForm>
          <ActionForm endpoint={api} action="units" className="row wrap" okText="Saved">
            <label className="small" style={{ flex: 1 }}>Business units <input name="units" defaultValue={S.unitsOf(venue).join(", ")} style={{ width: "100%" }} /></label>
            <button className="btn sm ghost">Save units</button>
          </ActionForm>
          {digital.length > 0 && <table><tbody>{digital.slice(0, 15).map((d) => { const r = d.receiptData as { seller?: string; sellerVat?: string; order?: number; buyer?: string } | null; return <tr key={d.id}><td className="small">{d.date}</td><td><b>{d.supplier}</b> <span className="muted small">{r?.sellerVat ? `VAT ${r.sellerVat} · ` : ""}receipt #{r?.order} · {r?.buyer} · {accountName(d.account)}{d.unit ? ` · ${d.unit}` : ""}</span></td><td className="r num">{eur(d.netCents + d.vatCents)}</td><td className="r">{d.paidAt ? <span className="chip ok">Matched</span> : <span className="chip plain">Awaiting card line</span>}</td></tr>; })}</tbody></table>}
        </section>
        <section className="panel">
          <h3>Bills</h3>
          {bills.length === 0 ? <span className="muted small">None yet.</span> : <table><tbody>{bills.slice(0, 60).map((b) => <tr key={b.id}><td className="small">{b.date}</td><td><b>{b.supplier}</b> <span className="muted small">{accountName(b.account)}{b.unit ? ` · ${b.unit}` : ""}{b.sourceOrderId ? " · digital receipt" : ""}{b.claimStaffId ? " · expense claim" : ""}{b.lifeMonths ? ` · written off over ${b.lifeMonths / 12} years` : ""}</span></td><td className="r num">{eur(b.netCents + b.vatCents)}</td><td className="r">{b.paidAt ? <span className="chip ok">{b.paidLineId ? "Paid · bank" : "Paid"}</span> : <span className="row" style={{ gap: 6, justifyContent: "flex-end" }}><ActionButton url={api} body={{ action: "paid", id: b.id }} label="Paid" ghost /><ActionButton url={api} body={{ action: "delete", id: b.id }} label="Remove" ghost confirmText="Remove this bill?" /></span>}</td></tr>)}</tbody></table>}
          {ag.total > 0 && <span className="muted small">To pay: {eur(ag.total)} · 31–60 days old {eur(ag.buckets.d60)} · 61–90 {eur(ag.buckets.d90)} · over 90 {eur(ag.buckets.older)}</span>}
        </section>
      </>
    );
  } else if (tab === "payroll") {
    const emps = await P.employees(venue);
    const runs = await P.payRuns(venue);
    const st = await integrationStatus(venue);
    const connected = new Set<string>([(st.payroll?.config as { format?: string } | undefined)?.format ?? "", st.deel ? "deel" : "", st.bizimply ? "bizimply" : ""]);
    const wk = new Date(Date.parse(`${today}T00:00:00Z`) - 6 * 86_400_000).toISOString().slice(0, 10);
    body = (
      <>
        <section className="panel stack">
          <h3>Run payroll</h3>
          <span className="muted small">Pay comes from clock-ins (with the Sunday premium and tips shared by hours). PAYE and USC are worked out on the cumulative basis from each person&apos;s RPN, PRSI from the 2026 Class A rates. Check the draft, approve it, then pay everyone with one bank file and enter the figures in your ROS payroll submission.</span>
          <ActionForm endpoint={api} action="payroll-draft" className="row wrap" okText="Drafted">
            <select name="frequency" defaultValue="weekly"><option value="weekly">Weekly</option><option value="fortnightly">Fortnightly</option><option value="monthly">Monthly</option></select>
            <label className="small">From <input name="periodStart" type="date" defaultValue={wk} required /></label>
            <label className="small">To <input name="periodEnd" type="date" defaultValue={today} required /></label>
            <label className="small">Pay date <input name="payDate" type="date" defaultValue={today} /></label>
            <button className="btn sm">Draft pay run</button>
          </ActionForm>
        </section>
        {runs.filter((r) => r.provider === "complete").map((r) => (
          <section key={r.id} className="panel stack">
            <div className="row wrap"><h3>Pay run · {r.periodStart} to {r.periodEnd}</h3><span className={`chip ${r.status === "final" ? "ok" : "warn"}`}>{r.status === "final" ? `Paid ${r.payDate}` : "Draft"}</span></div>
            <table><thead><tr><th>Employee</th><th className="r">Hours</th><th className="r">Gross</th><th className="r">PAYE</th><th className="r">USC</th><th className="r">PRSI</th><th className="r">Net</th></tr></thead><tbody>
              {r.slips.map((x) => <tr key={x.id}><td>{x.name}{x.tipsCents ? <span className="muted small"> · tips {eur(x.tipsCents)}</span> : null}</td><td className="r num">{(x.minutes / 60).toFixed(1)}</td><td className="r num">{eur(x.grossCents)}</td><td className="r num">{eur(x.payeCents)}</td><td className="r num">{eur(x.uscCents)}</td><td className="r num">{eur(x.employeePrsiCents)}</td><td className="r num"><b>{eur(x.netCents)}</b></td></tr>)}
              <tr><td><b>Total</b> <span className="muted small">employer PRSI {eur(r.employerPrsiCents)}</span></td><td></td><td className="r num">{eur(r.grossCents)}</td><td className="r num">{eur(r.payeCents)}</td><td className="r num">{eur(r.uscCents)}</td><td className="r num">{eur(r.employeePrsiCents)}</td><td className="r num"><b>{eur(r.netCents)}</b></td></tr>
            </tbody></table>
            {r.status === "draft" ? <ActionButton url={api} body={{ action: "payroll-approve", id: r.id }} label="Approve and send payslips" confirmText="Approve this pay run? Payslips are emailed and it goes into the books." /> : (
              <div className="row wrap" style={{ justifyContent: "flex-start", gap: 6 }}>
                <form method="get" action={api} className="row" style={{ gap: 6 }}><input type="hidden" name="sepa" value={r.id} /><input name="iban" placeholder="Pay from IBAN" required style={{ width: 230 }} /><button className="btn sm ghost">Bank file (SEPA)</button></form>
                <a className="btn sm ghost" href={`${api}?revenue=${r.id}`}>Figures for ROS</a>
              </div>
            )}
          </section>
        ))}
        <section className="panel stack">
          <h3>Employees</h3>
          <span className="muted small">Copy each person&apos;s figures from their RPN in ROS (Revenue sends one for every employment). No PPS numbers are stored: ROS already has them. IBANs are stored encrypted.</span>
          {emps.map((e) => (
            <details key={e.id} className="card">
              <summary style={{ cursor: "pointer" }}><b>{e.name}</b> <span className="muted small">{e.pay ? `${e.pay.frequency} · ${e.pay.rpn.basis}${e.pay.ibanLast4 ? ` · IBAN …${e.pay.ibanLast4}` : " · no IBAN"}${e.pay.active ? "" : " · not paid here"}` : "not set up for payroll"}</span></summary>
              <ActionForm endpoint={api} action="employee" className="stack" okText="Saved" style={{ marginTop: 8 }}>
                <input type="hidden" name="staffId" value={e.id} />
                <div className="two">
                  <label className="field">Paid<select name="frequency" defaultValue={e.pay?.frequency ?? "weekly"}><option value="weekly">Weekly</option><option value="fortnightly">Fortnightly</option><option value="monthly">Monthly</option></select></label>
                  <label className="field">Tax basis (RPN)<select name="basis" defaultValue={e.pay?.rpn.basis ?? "cumulative"}><option value="cumulative">Cumulative</option><option value="week1">Week 1 / Month 1</option><option value="emergency">Emergency (no RPN yet)</option></select></label>
                  <label className="field">Yearly tax credits (€)<input name="credits" inputMode="decimal" defaultValue={((e.pay?.rpn.taxCreditsAnnualCents ?? 400000) / 100).toFixed(2)} /></label>
                  <label className="field">Yearly 20% rate band (€)<input name="srcop" inputMode="decimal" defaultValue={((e.pay?.rpn.srcopAnnualCents ?? 4400000) / 100).toFixed(2)} /></label>
                  <label className="field">Employment ID (RPN)<input name="employmentId" defaultValue={e.pay?.employmentId ?? ""} /></label>
                  <label className="field">IBAN for wages{e.pay?.ibanLast4 ? <span className="muted small"> (…{e.pay.ibanLast4} saved; type to replace)</span> : null}<input name="iban" autoComplete="off" /></label>
                  <label className="field">Pay this year before joining (€)<input name="priorGross" inputMode="decimal" placeholder="0.00" /></label>
                  <label className="field">Tax / USC on it (€)<span className="row" style={{ gap: 6 }}><input name="priorPaye" inputMode="decimal" placeholder="Tax" /><input name="priorUsc" inputMode="decimal" placeholder="USC" /></span></label>
                </div>
                <div className="row wrap" style={{ justifyContent: "flex-start", gap: 12 }}>
                  <label className="toggle small"><input type="checkbox" name="uscExempt" defaultChecked={e.pay?.rpn.uscExempt} /> USC exempt</label>
                  <label className="toggle small"><input type="checkbox" name="prsiExempt" defaultChecked={e.pay?.rpn.prsiClass === "exempt"} /> PRSI exempt</label>
                  <label className="toggle small"><input type="checkbox" name="active" defaultChecked={e.pay?.active ?? true} /> Paid through Complete</label>
                </div>
                <button className="btn sm" style={{ alignSelf: "flex-start" }}>Save</button>
              </ActionForm>
            </details>
          ))}
        </section>
        <details className="panel">
          <summary style={{ cursor: "pointer" }}><b>Use other payroll software instead</b> <span className="muted small">(BrightPay, Thesaurus, Sage, Collsoft, Deel, Bizimply)</span></summary>
          <table style={{ marginTop: 8 }}><tbody>{PAYROLL_DIRECTORY.map((p2) => (
            <tr key={p2.id}><td><b>{p2.name}</b><div className="muted small">Complete sends: {p2.sends}</div></td><td className="small">{p2.how}</td><td className="r">{connected.has(p2.id) ? <span className="chip ok">Connected</span> : <Link className="small" href={`/office/${slug}/${p2.id === "deel" || p2.id === "bizimply" ? "integrations" : "payroll"}`}>Set up ›</Link>}</td></tr>
          ))}</tbody></table>
          <ActionForm endpoint={api} action="payrun" className="stack" okText="Added" reset style={{ marginTop: 8 }}>
            <b>Add a pay run from that software</b>
            <div className="two">
              <label className="field">Software<select name="provider" defaultValue="brightpay">{PAYROLL_DIRECTORY.map((p2) => <option key={p2.id} value={p2.id}>{p2.name}</option>)}</select></label>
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
        </details>
      </>
    );
  } else if (tab === "contacts") {
    const cs = await L.contacts(venue);
    body = (
      <section className="panel">
        <h3>Customers and suppliers</h3>
        {cs.length === 0 ? <span className="muted small">They appear here from your invoices and bills.</span> : (
          <table><thead><tr><th></th><th className="r">Owes you</th><th className="r">You owe</th><th></th></tr></thead><tbody>
            {cs.map((c) => <tr key={c.name}><td><b>{c.name}</b> <span className="muted small">{[c.invoices && `${c.invoices} sales docs`, c.bills && `${c.bills} bills`, c.email].filter(Boolean).join(" · ")}</span></td><td className="r num">{c.owesYou ? eur(c.owesYou) : ""}</td><td className="r num">{c.youOwe ? eur(c.youOwe) : ""}</td><td className="r">{c.owesYou > 0 && c.email ? <ActionButton url={api} body={{ action: "statement", customer: c.name }} label="Email statement" ghost /> : null}</td></tr>)}
          </tbody></table>
        )}
      </section>
    );
  } else {
    const all = await venueJournals(venue, start, to);
    const tb = trialBalanceRows(all);
    const bs = balanceSheet(all);
    const vat = await vatReturn(venue, today);
    const acct = sp.acct && sp.acct in CHART ? (sp.acct as Account) : null;
    const gl = acct ? accountLedger(all, acct, from) : null;
    const js = await L.journals(venue);
    const budgetsNow = await L.budgets(venue);
    const history = await L.booksHistory(venue);
    const [v] = [venue as typeof venue & { booksLockedTo?: string | null }];
    body = (
      <>
        <section className="panel stack">
          <div className="row wrap"><h3>VAT return (VAT3) · {vat.period.label}</h3>{vat.filed ? <span className="chip ok">Filed {vat.filed.at.toLocaleDateString("en-IE")}</span> : <span className="chip warn">Due by {new Date(vat.period.dueBy).toLocaleDateString("en-IE", { day: "numeric", month: "short" })}</span>}</div>
          <table><tbody>
            <tr><td>T1 VAT on sales</td><td className="r num">€{vat.figures.T1.toLocaleString("en-IE")}</td></tr>
            <tr><td>T2 VAT on purchases</td><td className="r num">€{vat.figures.T2.toLocaleString("en-IE")}</td></tr>
            <tr><td><b>{vat.figures.T3 ? "T3 to pay" : "T4 to reclaim"}</b></td><td className="r num"><b>€{(vat.figures.T3 || vat.figures.T4).toLocaleString("en-IE")}</b></td></tr>
          </tbody></table>
          {vat.changedSinceFiled && <div className="notice">Something changed in this period since it was filed. It falls into your next return.</div>}
          <span className="muted small">Type these into your VAT3 on ROS, then mark it filed: bills in the period lock.</span>
          {!vat.filed && <ActionButton url={api} body={{ action: "file-vat", date: today }} label="Mark as filed on ROS" confirmText={`Mark the ${vat.period.label} VAT return as filed?`} />}
        </section>
        <section className="panel">
          <h3>What you own and owe · at {to}</h3>
          <div className="two">
            <table><tbody>{bs.assets.map((r) => <tr key={r.account}><td><Link href={href("reports", `&acct=${r.account}`)}>{r.name}</Link></td><td className="r num">{eur(r.cents)}</td></tr>)}<tr><td><b>Total</b></td><td className="r num"><b>{eur(bs.totalAssets)}</b></td></tr></tbody></table>
            <table><tbody>{bs.liabilities.map((r) => <tr key={r.account}><td><Link href={href("reports", `&acct=${r.account}`)}>{r.name}</Link></td><td className="r num">{eur(r.cents)}</td></tr>)}<tr><td><b>Total</b></td><td className="r num"><b>{eur(bs.totalLiabilities)}</b></td></tr></tbody></table>
          </div>
          <span className="muted small">Net assets {eur(bs.equity)} = capital and opening balances {eur(bs.capitalCents)} + profit to date {eur(bs.profitToDate)}.</span>
        </section>
        {gl && acct && (
          <section className="panel">
            <div className="row"><h3>{CHART[acct].name} · from {from}</h3><Link className="small" href={href("reports")}>Close</Link></div>
            <table><tbody><tr><td colSpan={3} className="muted">Opening balance</td><td className="r num">{eur(gl.opening)}</td></tr>{gl.rows.slice(-200).map((r, i) => <tr key={i}><td className="small">{r.date}</td><td>{r.memo}</td><td className="r num">{eur(r.amount)}</td><td className="r num">{eur(r.balance)}</td></tr>)}</tbody></table>
          </section>
        )}
        <section className="panel">
          <h3>Trial balance · at {to}</h3>
          <table><thead><tr><th>Account</th><th className="r">Debit</th><th className="r">Credit</th></tr></thead><tbody>{tb.rows.map((r) => <tr key={r.account}><td><Link href={href("reports", `&acct=${r.account}`)}>{r.account} {r.name}</Link></td><td className="r num">{r.debit ? eur(r.debit) : ""}</td><td className="r num">{r.credit ? eur(r.credit) : ""}</td></tr>)}<tr><td><b>Total</b></td><td className="r num"><b>{eur(tb.debit)}</b></td><td className="r num"><b>{eur(tb.credit)}</b></td></tr></tbody></table>
        </section>
        <ActionForm endpoint={api} action="journal" className="panel stack" okText="Saved" reset>
          <h3>Journal or opening balances</h3>
          <span className="muted small">For your accountant&apos;s adjustments, or the balances you start with when you move to Complete Books. Debits must equal credits.</span>
          <div className="two">
            <label className="field">Date<input name="date" type="date" defaultValue={today} /></label>
            <label className="field">Description<input name="memo" maxLength={200} placeholder="Opening balances" /></label>
          </div>
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="row" style={{ gap: 6 }}>
              <select name={`a${i}`} style={{ flex: 2, minWidth: 0 }} defaultValue=""><option value="">Account…</option>{(Object.keys(CHART) as Account[]).map((a) => <option key={a} value={a}>{a} {CHART[a].name}</option>)}</select>
              <input name={`dr${i}`} inputMode="decimal" placeholder="Debit €" style={{ flex: 1, minWidth: 0 }} />
              <input name={`cr${i}`} inputMode="decimal" placeholder="Credit €" style={{ flex: 1, minWidth: 0 }} />
            </div>
          ))}
          <label className="toggle small"><input type="checkbox" name="opening" /> These are opening balances (may include bank accounts)</label>
          <button className="btn sm" style={{ alignSelf: "flex-start" }}>Save journal</button>
        </ActionForm>
        {js.length > 0 && <section className="panel"><h3>Journals</h3><table><tbody>{js.map((j) => <tr key={j.id}><td className="small">{j.date}</td><td>{j.memo}{j.opening ? " (opening)" : ""}</td><td className="r"><ActionButton url={api} body={{ action: "delete-journal", id: j.id }} label="Remove" ghost confirmText="Remove this journal?" /></td></tr>)}</tbody></table></section>}
        <ActionForm endpoint={api} action="budget" className="panel stack" okText="Saved" reset>
          <h3>Budgets</h3>
          <span className="muted small">A monthly figure per line; profit and loss shows it beside the actuals.</span>
          <div className="row wrap" style={{ justifyContent: "flex-start", gap: 6 }}>
            <select name="account">{(Object.keys(CHART) as Account[]).filter((a) => CHART[a].type === "income" || CHART[a].type === "expense").map((a) => <option key={a} value={a}>{CHART[a].name}</option>)}</select>
            <input name="monthly" inputMode="decimal" placeholder="€ a month (0 removes)" />
            <button className="btn sm ghost">Save budget</button>
          </div>
          {budgetsNow.length > 0 && <span className="muted small">{budgetsNow.map((b) => `${CHART[b.account as Account]?.name ?? b.account}: ${eur(b.monthlyCents)}`).join(" · ")}</span>}
        </ActionForm>
        {history.length > 0 && <section className="panel"><h3>History</h3><table><tbody>{history.map((h) => <tr key={h.id}><td className="small">{h.createdAt.toLocaleString("en-IE", { timeZone: venue.timezone, day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</td><td>{h.who}</td><td className="small">{h.action.replace(/_/g, " ")}</td></tr>)}</tbody></table></section>}
        <ActionForm endpoint={api} action="lock" className="panel stack" okText="Saved">
          <h3>Lock the books</h3>
          <span className="muted small">After the year end or once your accountant signs off, lock everything up to a date: nothing on or before it can change.</span>
          <div className="row" style={{ justifyContent: "flex-start", gap: 6 }}><input name="date" type="date" defaultValue={v.booksLockedTo ?? ""} /><button className="btn sm ghost">Save lock date</button></div>
        </ActionForm>
      </>
    );
  }

  return (
    <div className="page stack" style={{ maxWidth: 960 }}>
      <VenueTheme color={venue.brandColor} />
      <div>
        <div className="label">{venue.name}</div>
        <StaffNav setup={venue.status === "setup"} slug={slug} current="books" admin={staff.role === "admin"} />
        <div className="row wrap"><h1 style={{ fontSize: 28 }}>Books</h1><a className="btn sm ghost" href={`${api}?from=${from}&to=${to}`}>Download for your accountant</a></div>
        <p className="muted small" style={{ margin: 0 }}>Kept for you from every sale, refund, tip, delivery, waste, wage, payout and bank line. You only add bills and invoices that don&apos;t come through the app.</p>
      </div>
      <nav className="row wrap" style={{ justifyContent: "flex-start", gap: 6 }}>
        {TABS.map(([k, l]) => <Link key={k} href={href(k)} className={`btn sm ${k === tab ? "" : "ghost"}`}>{l}</Link>)}
      </nav>
      {(tab === "overview" || tab === "reports") && (
        <nav className="row wrap" style={{ justifyContent: "flex-start", gap: 6 }}>
          {Object.entries(ranges).map(([k, [l]]) => <Link key={k} href={`?tab=${tab}&p=${k}`} className={`chip ${k === key ? "ok" : "plain"}`} style={{ textDecoration: "none" }}>{l}</Link>)}
        </nav>
      )}
      {body}
    </div>
  );
}
