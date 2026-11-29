import { BANKS, BILL_CATEGORIES, CHART, PAYROLL_DIRECTORY, accountLedger, aged, balanceSheet, localDate, profitAndLoss, trialBalanceRows, vatPeriod, type Account, type BankKind } from "@round/core";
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

const TABS = [["overview", "Overview"], ["bank", "Bank"], ["invoices", "Invoices"], ["bills", "Bills"], ["payroll", "Payroll"], ["reports", "Reports"]] as const;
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
          {!vat.filed && <Link className="chip plain" href={href("reports")}>VAT3 due {new Date(vat.period.dueBy).toLocaleDateString("en-IE", { day: "numeric", month: "short" })}: €{(vat.figures.T3 || vat.figures.T4).toLocaleString("en-IE")} {vat.figures.T3 ? "to pay" : "back"}</Link>}
        </section>
        <section className="panel">
          <h3>Profit and loss · {label}</h3>
          <table><thead><tr><th></th><th className="r">{label}</th><th className="r muted">Before</th></tr></thead><tbody>
            {pl.rows.filter((r) => r.type === "income").map((r) => <tr key={r.account}><td>{r.name}</td><td className="r num">{eur(r.cents)}</td><td className="r num muted">{eur(pv(r.account))}</td></tr>)}
            {pl.rows.filter((r) => r.account === "5000" || r.account === "5100").map((r) => <tr key={r.account}><td>{r.name}</td><td className="r num">−{eur(r.cents)}</td><td className="r num muted">−{eur(pv(r.account))}</td></tr>)}
            <tr><td><b>Gross profit</b></td><td className="r num"><b>{eur(pl.grossProfit)}</b></td><td className="r num muted">{eur(prev.grossProfit)}</td></tr>
            {pl.rows.filter((r) => r.type === "expense" && r.account !== "5000" && r.account !== "5100").map((r) => <tr key={r.account}><td><Link href={href("reports", `&acct=${r.account}`)}>{r.name}</Link></td><td className="r num">−{eur(r.cents)}</td><td className="r num muted">−{eur(pv(r.account))}</td></tr>)}
            <tr><td><b>{pl.profit >= 0 ? "Profit" : "Loss"}</b></td><td className="r num"><b>{eur(pl.profit)}</b></td><td className="r num muted">{eur(prev.profit)}</td></tr>
          </tbody></table>
        </section>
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
          <h3>New invoice</h3>
          <span className="muted small">For functions, wedding balances and company accounts. Emailed with your VAT number; marked paid when the money shows up in the bank.</span>
          <div className="two">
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
          {invs.length === 0 ? <span className="muted small">None yet.</span> : <table><tbody>{invs.map((i) => <tr key={i.id}><td className="small">{i.number}</td><td><b>{i.customer}</b> <span className="muted small">{i.date} · due {i.dueDate}</span></td><td className="r num">{eur(i.totalCents)}</td><td className="r">{i.status === "sent" ? <span className="row" style={{ gap: 6, justifyContent: "flex-end" }}><span className="chip warn">Unpaid</span><ActionButton url={api} body={{ action: "void-invoice", id: i.id }} label="Void" ghost confirmText={`Void ${i.number}?`} /></span> : <span className={`chip ${i.status === "paid" ? "ok" : "plain"}`}>{i.status === "paid" ? "Paid" : "Void"}</span>}</td></tr>)}</tbody></table>}
          {ag.total > 0 && <span className="muted small">Owed to you: {eur(ag.total)} · overdue 31–60 days {eur(ag.buckets.d60)} · 61–90 {eur(ag.buckets.d90)} · over 90 {eur(ag.buckets.older)}</span>}
        </section>
      </>
    );
  } else if (tab === "bills") {
    const bills = await recentBills(venue);
    const ag = aged((await L.openItems(venue)).payable, today);
    body = (
      <>
        <ActionForm endpoint={api} action="bill" className="panel stack" okText="Bill added" reset>
          <h3>Add a bill</h3>
          <span className="muted small">Only bills that don&apos;t come through Complete (stock deliveries, wages and Complete&apos;s own invoice are already in). Paying it from the bank reconciles it.</span>
          <div className="two">
            <label className="field">From<input name="supplier" required maxLength={80} placeholder="ESB, landlord, IMRO…" /></label>
            <label className="field">For<select name="account" required>{BILL_CATEGORIES.map((a) => <option key={a} value={a}>{CHART[a].name}</option>)}</select></label>
            <label className="field">Amount before VAT (€)<input name="net" inputMode="decimal" required placeholder="0.00" /></label>
            <label className="field">VAT<select name="vatRate" defaultValue="23">{VAT_OPTS()}</select></label>
            <label className="field">Date<input name="date" type="date" defaultValue={today} /></label>
            <label className="toggle small" style={{ alignSelf: "end" }}><input type="checkbox" name="paid" /> Already paid (not through a bank account here)</label>
          </div>
          <button className="btn sm" style={{ alignSelf: "flex-start" }}>Add bill</button>
        </ActionForm>
        <section className="panel">
          <h3>Bills</h3>
          {bills.length === 0 ? <span className="muted small">None yet.</span> : <table><tbody>{bills.slice(0, 60).map((b) => <tr key={b.id}><td className="small">{b.date}</td><td><b>{b.supplier}</b> <span className="muted small">{accountName(b.account)}</span></td><td className="r num">{eur(b.netCents + b.vatCents)}</td><td className="r">{b.paidAt ? <span className="chip ok">{b.paidLineId ? "Paid · bank" : "Paid"}</span> : <span className="row" style={{ gap: 6, justifyContent: "flex-end" }}><ActionButton url={api} body={{ action: "paid", id: b.id }} label="Paid" ghost /><ActionButton url={api} body={{ action: "delete", id: b.id }} label="Remove" ghost confirmText="Remove this bill?" /></span>}</td></tr>)}</tbody></table>}
          {ag.total > 0 && <span className="muted small">To pay: {eur(ag.total)} · 31–60 days old {eur(ag.buckets.d60)} · 61–90 {eur(ag.buckets.d90)} · over 90 {eur(ag.buckets.older)}</span>}
        </section>
      </>
    );
  } else if (tab === "payroll") {
    const runs = await L.payrollRuns(venue);
    const st = await integrationStatus(venue);
    const connected = new Set<string>([(st.payroll?.config as { format?: string } | undefined)?.format ?? "", st.deel ? "deel" : "", st.bizimply ? "bizimply" : ""]);
    body = (
      <>
        <section className="panel stack">
          <h3>Payroll software</h3>
          <span className="muted small">Payroll stays in Revenue-approved software (it files with Revenue and does PAYE, USC and PRSI). Complete sends it hours and pay from clock-ins, and each pay run&apos;s totals come back here, so wages, Revenue and net pay are in your books and match in the bank.</span>
          <table><tbody>{PAYROLL_DIRECTORY.map((p) => (
            <tr key={p.id}>
              <td><b>{p.name}</b><div className="muted small">Complete sends: {p.sends}</div></td>
              <td className="small">{p.how}</td>
              <td className="r">{connected.has(p.id) ? <span className="chip ok">Connected</span> : <Link className="small" href={`/office/${slug}/${p.id === "deel" || p.id === "bizimply" ? "integrations" : "payroll"}`}>Set up ›</Link>}</td>
            </tr>
          ))}</tbody></table>
        </section>
        <ActionForm endpoint={api} action="payrun" className="panel stack" okText="Added" reset>
          <h3>Add a pay run</h3>
          <span className="muted small">Copy the totals from your payroll software&apos;s summary for the period. Gross must equal net plus deductions. Once you add pay runs, they replace the clock-in estimate of wages.</span>
          <div className="two">
            <label className="field">Software<select name="provider" defaultValue={[...connected].find((c) => PAYROLL_DIRECTORY.some((p) => p.id === c)) || "brightpay"}>{PAYROLL_DIRECTORY.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
            <label className="field">Pay date<input name="payDate" type="date" defaultValue={today} /></label>
            <label className="field">Period from<input name="periodStart" type="date" required /></label>
            <label className="field">Period to<input name="periodEnd" type="date" required /></label>
            <label className="field">Gross pay (€)<input name="gross" inputMode="decimal" required /></label>
            <label className="field">Of which tips (€)<input name="tips" inputMode="decimal" placeholder="0.00" /></label>
            <label className="field">PAYE (€)<input name="paye" inputMode="decimal" required /></label>
            <label className="field">USC (€)<input name="usc" inputMode="decimal" required /></label>
            <label className="field">Employee PRSI (€)<input name="eePrsi" inputMode="decimal" required /></label>
            <label className="field">Employer PRSI (€)<input name="erPrsi" inputMode="decimal" required /></label>
            <label className="field">Other deductions (€)<input name="other" inputMode="decimal" placeholder="0.00" /></label>
            <label className="field">Net pay (€)<input name="net" inputMode="decimal" required /></label>
          </div>
          <button className="btn sm" style={{ alignSelf: "flex-start" }}>Add pay run</button>
        </ActionForm>
        {runs.length > 0 && (
          <section className="panel">
            <h3>Pay runs</h3>
            <table><thead><tr><th>Period</th><th className="r">Gross</th><th className="r">Revenue</th><th className="r">Net</th></tr></thead><tbody>{runs.map((r) => <tr key={r.id}><td className="small">{r.periodStart} – {r.periodEnd} <span className="muted">{PAYROLL_DIRECTORY.find((p) => p.id === r.provider)?.name}</span></td><td className="r num">{eur(r.grossCents)}</td><td className="r num">{eur(r.payeCents + r.uscCents + r.employeePrsiCents + r.employerPrsiCents)}</td><td className="r num">{eur(r.netCents)}</td></tr>)}</tbody></table>
          </section>
        )}
      </>
    );
  } else {
    const all = await venueJournals(venue, start, to);
    const tb = trialBalanceRows(all);
    const bs = balanceSheet(all);
    const vat = await vatReturn(venue, today);
    const acct = sp.acct && sp.acct in CHART ? (sp.acct as Account) : null;
    const gl = acct ? accountLedger(all, acct, from) : null;
    const js = await L.journals(venue);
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
