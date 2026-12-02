"use client";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { eur } from "./format";
import { toast } from "./Toasts";

interface Item {
  id: string;
  name: string;
  priceCents: number;
  station: "bar" | "kitchen";
  soldOut: boolean;
  options?: { name: string; required?: boolean; max?: number; choices: { name: string; priceCents: number }[] }[];
}
const keyOf = (id: string, options: string[] = []) => [id, ...[...options].sort()].join("|");
const parseKey = (k: string) => { const [id, ...options] = k.split("|"); return { id, options }; };
interface Cat {
  id: string;
  name: string;
  items: Item[];
}
interface Sale {
  id: string;
  number: number;
  amountPaidCents: number;
  provider: string;
  status: string;
  paidAt: string | null;
  lines: { name: string; qty: number }[];
}
type Pay = null | { kind: "cash" } | { kind: "card"; waiting: boolean } | { kind: "room" } | { kind: "tab" };
interface TabView {
  id: string;
  name: string;
  tableNumber: number | null;
  totalCents: number;
  rounds: number;
}
const DISCOUNT_REASONS = ["Staff discount", "Manager comp", "Complaint", "Promotion", "Regular", "Other"];

/**
 * Card payments on the venue's myPOS terminal. Inside the Complete app on a myPOS Android terminal
 * the native MyposTerminal plugin takes the payment directly; otherwise staff key the amount into
 * the terminal and confirm here.
 */
async function terminalPay(amountCents: number, reference: string): Promise<{ approved: boolean; ref?: string } | null> {
  const plugin = (window as unknown as { Capacitor?: { Plugins?: { MyposTerminal?: { purchase: (o: object) => Promise<{ approved: boolean; authCode?: string }> } } } }).Capacitor?.Plugins?.MyposTerminal;
  if (!plugin) return null;
  const r = await plugin.purchase({ amountCents, currency: "EUR", reference });
  return { approved: r.approved, ref: r.authCode };
}

const QUEUE = "complete-till-offline";
function readQueue(): string[] {
  try { return JSON.parse(localStorage.getItem(QUEUE) ?? "[]"); } catch { return []; }
}
function writeQueue(q: string[]) {
  try { localStorage.setItem(QUEUE, JSON.stringify(q)); } catch { /* storage full or blocked */ }
}

const DRAWER_KEY = "complete-till-drawer";

/** This till's drawer (set once per device) and cash in or out of it during the day: paid-outs, safe drops, pay-ins. */
function DrawerBar({ drawers, drawer, setDrawer }: { drawers: string[]; drawer: string; setDrawer: (d: string) => void }) {
  const [move, setMove] = useState<null | "paid_out" | "drop" | "pay_in">(null);
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  async function save() {
    const res = await fetch("/api/staff/close", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "cash", drawer, kind: move, amount, note }) });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) return toast(d.error ?? "Couldn't record that", { kind: "err" });
    toast(d.message, { kind: "ok" });
    setMove(null); setAmount(""); setNote("");
  }
  return (
    <div className="stack" style={{ gap: 6 }}>
      <div className="row wrap" style={{ gap: 6, justifyContent: "flex-start", alignItems: "center" }}>
        <span className="small muted">Drawer</span>
        {drawers.length > 1 ? (
          <select value={drawer} onChange={(e) => { setDrawer(e.target.value); try { localStorage.setItem(DRAWER_KEY, e.target.value); } catch { /* private mode */ } }} aria-label="This till's drawer" style={{ width: "auto" }}>
            {!drawer && <option value="">Choose…</option>}
            {drawers.map((d) => <option key={d}>{d}</option>)}
          </select>
        ) : <b className="small">{drawer}</b>}
        {(["paid_out", "drop", "pay_in"] as const).map((k) => <button key={k} className={`btn sm ${move === k ? "" : "ghost"}`} disabled={!drawer} onClick={() => setMove(move === k ? null : k)}>{k === "paid_out" ? "Paid out" : k === "drop" ? "Safe drop" : "Pay in"}</button>)}
      </div>
      {move && (
        <div className="row wrap" style={{ gap: 6, justifyContent: "flex-start" }}>
          <input inputMode="decimal" placeholder="€" value={amount} onChange={(e) => setAmount(e.target.value)} style={{ width: 90 }} aria-label="Amount" />
          <input placeholder={move === "paid_out" ? "What for (keep the receipt)" : move === "drop" ? "Bag or note (optional)" : "Why (e.g. change from the safe)"} value={note} onChange={(e) => setNote(e.target.value)} style={{ flex: 1, minWidth: 160 }} aria-label="Note" />
          <button className="btn sm" onClick={save} disabled={!amount}>Record</button>
        </div>
      )}
    </div>
  );
}

export function Till({ cats, recent, canRefundAll, hotel = false, tabs = [], drawers = ["Bar"] }: { cats: Cat[]; recent: Sale[]; canRefundAll: boolean; hotel?: boolean; tabs?: TabView[]; drawers?: string[] }) {
  const router = useRouter();
  const [drawer, setDrawer] = useState(drawers.length === 1 ? drawers[0] : "");
  useEffect(() => {
    try { const d = localStorage.getItem(DRAWER_KEY); if (d && drawers.includes(d)) setDrawer(d); } catch { /* private mode */ }
  }, [drawers]);
  const [cat, setCat] = useState(cats[0]?.id);
  const [cart, setCart] = useState<Record<string, number>>({});
  const [table, setTable] = useState("");
  const [pay, setPay] = useState<Pay>(null);
  const [tendered, setTendered] = useState("");
  const [room, setRoom] = useState("");
  const [discount, setDiscount] = useState<{ pct: number; reason: string } | null>(null);
  const [tabName, setTabName] = useState("");
  const [closing, setClosing] = useState<TabView | null>(null);
  const [busy, setBusy] = useState(false);
  const [key, setKey] = useState(() => crypto.randomUUID());
  const [pending, setPending] = useState(0);
  // Sales saved while offline go up as soon as the connection is back.
  useEffect(() => {
    let running = false;
    const flush = async () => {
      if (running || !navigator.onLine) return;
      running = true;
      const q = readQueue();
      for (const body of [...q]) {
        try {
          const r = await fetch("/api/staff/till", { method: "POST", headers: { "Content-Type": "application/json" }, body });
          if (r.ok || (r.status >= 400 && r.status < 500)) {
            writeQueue(readQueue().filter((b) => b !== body));
            if (!r.ok) toast(`An offline sale couldn't be recorded: ${(await r.json().catch(() => ({}))).error ?? r.status}`, { kind: "err" });
          }
        } catch {
          break; // still offline
        }
      }
      setPending(readQueue().length);
      running = false;
      if (q.length && !readQueue().length) { toast("Offline sales sent", { kind: "ok" }); router.refresh(); }
    };
    setPending(readQueue().length);
    flush();
    window.addEventListener("online", flush);
    const t = setInterval(flush, 20_000);
    return () => { window.removeEventListener("online", flush); clearInterval(t); };
  }, [router]);
  function queueSale(body: string) {
    writeQueue([...readQueue(), body]);
    setPending(readQueue().length);
  }
  const items = useMemo(() => new Map(cats.flatMap((c) => c.items).map((i) => [i.id, i])), [cats]);
  const lines = Object.entries(cart).filter(([k, q]) => q > 0 && items.has(parseKey(k).id)).map(([key, qty]) => {
    const { id, options } = parseKey(key), item = items.get(id)!;
    const gi = (o: string) => (item.options ?? []).findIndex((g) => g.name === o.split(": ")[0]);
      const picked = [...options].sort((a, b) => gi(a) - gi(b)).map((o) => { const [g, c] = o.split(": "); return item.options?.find((x) => x.name === g)?.choices.find((x) => x.name === c); });
    return { key, item, qty, options, label: picked.map((p) => p?.name).filter(Boolean).join(", "), unit: item.priceCents + picked.reduce((sum, p) => sum + (p?.priceCents ?? 0), 0) };
  });
  const qtyOf = (id: string) => Object.entries(cart).filter(([k]) => parseKey(k).id === id).reduce((sum, [, q]) => sum + q, 0);
  const [picking, setPicking] = useState<Item | null>(null);
  const [picks, setPicks] = useState<string[]>([]);
  const subtotal = lines.reduce((s, l) => s + l.unit * l.qty, 0);
  const discountCents = discount ? Math.round((subtotal * discount.pct) / 100) : 0;
  const total = subtotal - discountCents;
  const food = lines.some((l) => l.item.station === "kitchen");
  const add = (id: string, d: number) => setCart((c) => ({ ...c, [id]: Math.max(0, (c[id] ?? 0) + d) }));
  const reset = () => {
    setCart({});
    setTable("");
    setPay(null);
    setTendered("");
    setRoom("");
    setDiscount(null);
    setTabName("");
    setKey(crypto.randomUUID());
  };

  async function complete(method: "cash" | "card" | "room" | "tab", extra: { tenderedCents?: number; cardRef?: string; roomNumber?: string; tabId?: string; tabName?: string }) {
    if ((method === "cash" || method === "card") && !drawer) return toast("Choose this till's drawer first (top of the screen)", { kind: "err" });
    setBusy(true);
    const body = JSON.stringify({ key, method, drawer, lines: lines.map((l) => ({ menuItemId: l.item.id, qty: l.qty, options: l.options.length ? l.options : undefined })), tableNumber: food ? Number(table) : null, discountCents, discountReason: discount?.reason, ...extra });
    // No connection: cash and card-terminal sales are kept on this device and sent when it's back (each sale has its own key, so it's only ever recorded once).
    const offlineOk = method === "cash" || method === "card";
    if (offlineOk && typeof navigator !== "undefined" && !navigator.onLine) {
      queueSale(body);
      toast(`Saved offline: ${eur(total)}. It sends when the connection's back.`, { kind: "ok" });
      reset();
      setBusy(false);
      return;
    }
    try {
      let res: Response;
      try {
        res = await fetch("/api/staff/till", { method: "POST", headers: { "Content-Type": "application/json" }, body });
      } catch (netErr) {
        if (!offlineOk) throw new Error("No connection: tabs and room charges need the internet");
        queueSale(body);
        toast(`Saved offline: ${eur(total)}. It sends when the connection's back.`, { kind: "ok" });
        reset();
        return;
      }
      const d = await res.json();
      if (!res.ok) throw new Error(d.error);
      toast(method === "tab" ? `Added ${eur(d.totalCents)} to the tab` : `Sale #${d.number}: ${eur(d.totalCents)}${method === "cash" && d.changeCents ? ` · change ${eur(d.changeCents)}` : ""}${food ? ` · food to table ${table}` : ""}`, { kind: "ok" });
      reset();
      router.refresh();
    } catch (e) {
      toast((e as Error).message, { kind: "err" });
    } finally {
      setBusy(false);
    }
  }

  async function card() {
    setPay({ kind: "card", waiting: true });
    try {
      const r = await terminalPay(total, key.slice(0, 18));
      if (r === null) return setPay({ kind: "card", waiting: false }); // separate terminal: staff confirm
      if (!r.approved) {
        toast("Card declined on the terminal", { kind: "err" });
        return setPay(null);
      }
      await complete("card", { cardRef: r.ref });
    } catch {
      toast("The terminal didn't respond. Check it and try again.", { kind: "err" });
      setPay(null);
    }
  }

  const tenderedCents = Math.round(Number(tendered.replace(",", ".") || "0") * 100);
  return (
    <div className="till">
      <section className="stack" style={{ gap: 10, minWidth: 0 }}>
        <DrawerBar drawers={drawers} drawer={drawer} setDrawer={setDrawer} />
        {pending > 0 && <div className="notice" role="status">{pending} sale{pending === 1 ? "" : "s"} saved offline: sending when the connection&apos;s back. Keep this screen open.</div>}
        <nav className="subtabs" aria-label="Menu sections">
          {cats.map((c) => (
            <button key={c.id} className="chipbtn" aria-current={cat === c.id ? "page" : undefined} onClick={() => setCat(c.id)}>
              {c.name}
            </button>
          ))}
        </nav>
        <div className="tillgrid">
          {cats
            .find((c) => c.id === cat)
            ?.items.map((i) => (
              <button key={i.id} className={`tillbtn ${i.station}`} disabled={i.soldOut || busy} onClick={() => (i.options?.length ? (setPicks([]), setPicking(i)) : add(i.id, 1))}>
                <b>{i.name}</b>
                <span className="num">{i.soldOut ? "Sold out" : eur(i.priceCents)}</span>
                {!!qtyOf(i.id) && <span className="badge num">{qtyOf(i.id)}</span>}
              </button>
            ))}
        </div>
        {tabs.length > 0 && (
          <section className="panel stack">
            <h3>Open tabs</h3>
            {tabs.map((t) => (
              <div key={t.id} className="row">
                <span><b>{t.name}</b> <span className="muted small">· {t.rounds} {t.rounds === 1 ? "round" : "rounds"}</span></span>
                <span className="row" style={{ gap: 6 }}>
                  <b className="num">{eur(t.totalCents)}</b>
                  <button className="btn sm" onClick={() => setClosing(t)}>Close tab</button>
                </span>
              </div>
            ))}
            {closing && (
              <div className="card stack" style={{ gap: 8 }}>
                <b>Close {closing.name}: {eur(closing.totalCents)}</b>
                <div className="row wrap" style={{ justifyContent: "flex-start" }}>
                  {(["cash", "card", ...(hotel ? ["room"] : [])] as const).map((m) => (
                    <button
                      key={m}
                      className="btn sm"
                      disabled={busy}
                      onClick={async () => {
                        let roomNumber: string | null = null;
                        if (m === "room") roomNumber = prompt("Room number")?.trim() || null;
                        if (m === "room" && !roomNumber) return;
                        if (m === "card" && !confirm(`Take ${eur(closing.totalCents)} on the myPOS terminal. Approved?`)) return;
                        setBusy(true);
                        const res = await fetch("/api/staff/till", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "closeTab", tabId: closing.id, method: m, roomNumber, drawer }) });
                        const d = await res.json();
                        setBusy(false);
                        if (!res.ok) return toast(d.error, { kind: "err" });
                        toast(`${closing.name}'s tab paid: ${eur(d.totalCents)}`, { kind: "ok" });
                        setClosing(null);
                        router.refresh();
                      }}
                    >
                      {m === "cash" ? "Cash" : m === "card" ? "Card" : "Room"}
                    </button>
                  ))}
                  <button className="btn sm ghost" onClick={() => setClosing(null)}>Cancel</button>
                </div>
              </div>
            )}
          </section>
        )}
        <details className="panel">
          <summary style={{ cursor: "pointer" }}>
            <b>Recent sales</b>
          </summary>
          <table style={{ marginTop: 8 }}>
            <tbody>
              {recent.map((s) => {
                const recentEnough = s.paidAt && Date.now() - new Date(s.paidAt).getTime() < 15 * 60_000;
                return (
                  <tr key={s.id}>
                    <td className="num">#{s.number}</td>
                    <td className="small">{s.lines.map((l) => `${l.qty} × ${l.name}`).join(", ")}</td>
                    <td className="small">{s.status === "open" ? "On tab" : s.provider === "cash" ? "Cash" : s.provider === "room" ? "Room" : "Card"}</td>
                    <td className="r num">{eur(s.amountPaidCents)}</td>
                    <td className="r">
                      {s.status === "refunded" || s.status === "cancelled" ? (
                        <span className="chip crit">{s.status === "cancelled" ? "Voided" : "Refunded"}</span>
                      ) : (canRefundAll || recentEnough) ? (
                        <button
                          className="btn sm ghost"
                          onClick={async () => {
                            if (!confirm(`Refund sale #${s.number} (${eur(s.amountPaidCents)})?${s.provider === "cash" ? " Give the cash back from the drawer." : " Refund the card on the myPOS terminal too."}`)) return;
                            const res = await fetch("/api/staff/till", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "refund", orderId: s.id, drawer }) });
                            const d = await res.json();
                            if (!res.ok) return toast(d.error, { kind: "err" });
                            toast(`Sale #${s.number} refunded`, { kind: "ok" });
                            router.refresh();
                          }}
                        >
                          Refund
                        </button>
                      ) : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {recent.length === 0 && <div className="empty">No till sales yet.</div>}
        </details>
      </section>

      <aside className="panel stack tillcart">
        <h3>Current sale</h3>
          {picking && (
            <div className="panel stack" style={{ gap: 6, background: "var(--sunk)" }}>
              <b>{picking.name}</b>
              {(picking.options ?? []).map((g) => {
                const max = g.max ?? 1, n = picks.filter((p) => p.startsWith(`${g.name}: `)).length;
                return (
                  <div key={g.name} className="stack" style={{ gap: 4 }}>
                    <span className="small"><b>{g.name}</b>{g.required ? " *" : ""}</span>
                    <div className="row wrap" style={{ gap: 4, justifyContent: "flex-start" }}>
                      {g.choices.map((c) => {
                        const k = `${g.name}: ${c.name}`, on = picks.includes(k);
                        return <button key={k} className={`btn sm ${on ? "" : "ghost"}`} disabled={!on && max > 1 && n >= max} onClick={() => setPicks((ps) => (on ? ps.filter((x) => x !== k) : max > 1 ? [...ps, k] : [...ps.filter((x) => !x.startsWith(`${g.name}: `)), k]))}>{c.name}{c.priceCents ? ` +${eur(c.priceCents)}` : ""}</button>;
                      })}
                    </div>
                  </div>
                );
              })}
              <div className="row" style={{ gap: 6, justifyContent: "flex-start" }}>
                <button className="btn sm" disabled={(picking.options ?? []).some((g) => g.required && !picks.some((p) => p.startsWith(`${g.name}: `)))} onClick={() => { add(keyOf(picking.id, picks), 1); setPicking(null); }}>Add</button>
                <button className="btn sm ghost" onClick={() => setPicking(null)}>Cancel</button>
              </div>
            </div>
          )}
        {lines.length === 0 ? (
          <div className="empty">Tap items to add them.</div>
        ) : (
          <div className="stack" style={{ gap: 4 }}>
            {lines.map((l) => (
              <div key={l.key} className="row">
                <span style={{ minWidth: 0 }}>
                  {l.qty} × {l.item.name}{l.label ? ` (${l.label})` : ""}
                </span>
                <span className="row" style={{ gap: 6 }}>
                  <span className="num">{eur(l.unit * l.qty)}</span>
                  <button className="btn sm ghost" aria-label={`Remove one ${l.item.name}`} onClick={() => add(l.key, -1)}>
                    −
                  </button>
                </span>
              </div>
            ))}
          </div>
        )}
        {food && (
          <label className="field">
            Table for the food
            <input inputMode="numeric" value={table} onChange={(e) => setTable(e.target.value.replace(/\D/g, ""))} placeholder="e.g. 7" />
          </label>
        )}
        {lines.length > 0 && !pay && (
          discount ? (
            <div className="row small">
              <span>{discount.reason} ({discount.pct}%)</span>
              <span className="row" style={{ gap: 6 }}>
                <span className="num">−{eur(discountCents)}</span>
                <button className="btn sm ghost" onClick={() => setDiscount(null)} aria-label="Remove discount">×</button>
              </span>
            </div>
          ) : (
            <details>
              <summary className="small" style={{ cursor: "pointer" }}>Discount or comp</summary>
              <div className="stack" style={{ gap: 6, marginTop: 6 }}>
                <div className="qchips">
                  {[10, 20, 50, 100].map((p) => (
                    <button key={p} onClick={() => setDiscount({ pct: p, reason: p === 100 ? "Manager comp" : "Staff discount" })}>{p === 100 ? "Comp (free)" : `${p}%`}</button>
                  ))}
                </div>
                <span className="muted small">Over 20% and comps need a manager. Every discount needs a reason.</span>
              </div>
            </details>
          )
        )}
        {discount && !pay && (
          <label className="field">
            Reason
            <select value={discount.reason} onChange={(e) => setDiscount({ ...discount, reason: e.target.value })}>
              {DISCOUNT_REASONS.map((r) => <option key={r}>{r}</option>)}
            </select>
          </label>
        )}
        <div className="row total">
          <span>Total</span>
          <b className="num">{eur(total)}</b>
        </div>
        {!pay && (
          <div className="two" style={{ gap: 8 }}>
            <button className="btn block" disabled={!lines.length || busy || (food && !table)} onClick={() => setPay({ kind: "cash" })}>
              Cash
            </button>
            <button className="btn block" disabled={!lines.length || busy || (food && !table)} onClick={card}>
              Card
            </button>
            <button className="btn ghost block" style={{ gridColumn: "1 / -1" }} disabled={!lines.length || busy || (food && !table)} onClick={() => setPay({ kind: "tab" })}>
              Put on a tab
            </button>
            {hotel && (
              <button className="btn ghost block" style={{ gridColumn: "1 / -1" }} disabled={!lines.length || busy || (food && !table)} onClick={() => setPay({ kind: "room" })}>
                Charge to room
              </button>
            )}
          </div>
        )}
        {pay?.kind === "tab" && (
          <div className="stack" style={{ gap: 8 }}>
            {tabs.length > 0 && (
              <div className="qchips">
                {tabs.map((t) => (
                  <button key={t.id} disabled={busy} onClick={() => complete("tab", { tabId: t.id })}>
                    {t.name} · {eur(t.totalCents)}
                  </button>
                ))}
              </div>
            )}
            <label className="field">
              Or open a new tab
              <input value={tabName} onChange={(e) => setTabName(e.target.value.slice(0, 40))} placeholder="Name or table, e.g. Seán, Table 7" />
            </label>
            <div className="row" style={{ justifyContent: "flex-start" }}>
              <button className="btn" disabled={busy || !tabName.trim()} onClick={() => complete("tab", { tabName })}>
                Open tab with {eur(total)}
              </button>
              <button className="btn ghost" onClick={() => setPay(null)}>Back</button>
            </div>
          </div>
        )}
        {pay?.kind === "room" && (
          <div className="stack" style={{ gap: 8 }}>
            <label className="field">
              Room number
              <input value={room} onChange={(e) => setRoom(e.target.value.replace(/[^A-Za-z0-9-]/g, ""))} autoFocus />
            </label>
            <span className="muted small">Check the guest&apos;s name against the room before charging.</span>
            <div className="row" style={{ justifyContent: "flex-start" }}>
              <button className="btn" disabled={busy || !room} onClick={() => complete("room", { roomNumber: room })}>
                Charge {eur(total)} to room {room}
              </button>
              <button className="btn ghost" onClick={() => setPay(null)}>
                Back
              </button>
            </div>
          </div>
        )}
        {pay?.kind === "cash" && (
          <div className="stack" style={{ gap: 8 }}>
            <div className="qchips">
              {[total, Math.ceil(total / 500) * 500, Math.ceil(total / 1000) * 1000, Math.ceil(total / 2000) * 2000, 5000]
                .filter((v, i, a) => v >= total && a.indexOf(v) === i)
                .slice(0, 4)
                .map((v) => (
                  <button key={v} onClick={() => setTendered((v / 100).toFixed(2))}>
                    {v === total ? "Exact" : eur(v)}
                  </button>
                ))}
            </div>
            <label className="field">
              Cash given (€)
              <input inputMode="decimal" value={tendered} onChange={(e) => setTendered(e.target.value)} autoFocus />
            </label>
            {tenderedCents >= total && <div className="notice">Change: <b className="num">{eur(tenderedCents - total)}</b></div>}
            <div className="row" style={{ justifyContent: "flex-start" }}>
              <button className="btn" disabled={busy || tenderedCents < total} onClick={() => complete("cash", { tenderedCents })}>
                Complete sale
              </button>
              <button className="btn ghost" onClick={() => setPay(null)}>
                Back
              </button>
            </div>
          </div>
        )}
        {pay?.kind === "card" && (
          <div className="stack" style={{ gap: 8 }}>
            {pay.waiting ? (
              <div className="notice">Waiting for the card on the terminal…</div>
            ) : (
              <>
                <div className="notice">
                  Take <b className="num">{eur(total)}</b> on the myPOS terminal, then confirm.
                </div>
                <div className="row" style={{ justifyContent: "flex-start" }}>
                  <button className="btn" disabled={busy} onClick={() => complete("card", {})}>
                    Approved
                  </button>
                  <button className="btn ghost" onClick={() => setPay(null)}>
                    Declined / cancel
                  </button>
                </div>
              </>
            )}
          </div>
        )}
        {lines.length > 0 && !pay && (
          <button className="btn ghost sm" onClick={reset}>
            Clear sale
          </button>
        )}
      </aside>
    </div>
  );
}
