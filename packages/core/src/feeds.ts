import { localDate } from "./xero";

/**
 * Read-only feeds from systems a venue already uses:
 * - Revolut Merchant POS (counter sales on Revolut's own till) → a till import per trading day
 * - MarketMan (inventory items with pack costs) → stock item costs and suggested recipes
 * - Snapfix (maintenance tasks) → Complete's Fix list
 * Nothing here moves money or writes back to the other system.
 */

const words = (s: string) => s.toUpperCase().replace(/'/g, "").match(/[A-Z0-9]+/g) ?? [];

// ---------------------------------------------------------------- Revolut Merchant POS

export type RevolutPosOrder = {
  id: string;
  type: string;
  state: string;
  created_at: string;
  amount: number;
  line_items?: { name: string; unit_price_amount: number; quantity: { value: number }; total_amount: number; taxes?: { name?: string; amount?: number }[] }[];
};

export type TillLine = { name: string; qty: number; grossCents: number; vatRate: 9 | 23 };

/** Revolut's tax on a line, as a rate. 9 when the line was taxed at the reduced rate, else 23. */
export function lineVatRate(l: NonNullable<RevolutPosOrder["line_items"]>[number]): 9 | 23 {
  const tax = (l.taxes ?? []).reduce((s, x) => s + (x.amount ?? 0), 0);
  if (tax > 0 && l.total_amount > tax) return Math.round((tax * 100) / (l.total_amount - tax)) <= 15 ? 9 : 23;
  return (l.taxes ?? []).some((x) => /reduced|9/i.test(x.name ?? "")) ? 9 : 23;
}

/** A plain amount keyed into the card machine at or above this is a room payment or deposit (already in the PMS); below it, a bar or café sale. */
export const KEYED_SALE_LIMIT_CENTS = 15_000;

/**
 * Completed counter sales grouped by the venue's trading day. "Custom amount" sales of €150 or more are
 * left out (room payments and deposits already in the PMS); smaller ones are bar or café sales keyed in by hand.
 * An order whose lines don't add up to what was paid (a whole-bill discount) is scaled to the amount paid.
 */
export function revolutPosDays(orders: RevolutPosOrder[], timezone: string) {
  const days = new Map<string, Map<string, TillLine>>();
  let skipped = 0, skippedCents = 0;
  for (const o of orders) {
    if (o.type !== "payment" || o.state !== "completed") continue;
    const lines = (o.line_items ?? []).filter((l) => l.name.trim().toLowerCase() !== "discount");
    const keyed = !lines.length || lines.some((l) => l.name.trim().toLowerCase() === "custom amount");
    if (keyed && o.amount >= KEYED_SALE_LIMIT_CENTS) {
      skipped++;
      skippedCents += o.amount;
      continue;
    }
    if (keyed) {
      const day = localDate(new Date(o.created_at), timezone), m = days.get(day) ?? new Map<string, TillLine>();
      days.set(day, m);
      const cur = m.get("Keyed amount|23") ?? { name: "Keyed amount", qty: 0, grossCents: 0, vatRate: 23 as const };
      cur.qty += 1;
      cur.grossCents += o.amount;
      m.set("Keyed amount|23", cur);
      continue;
    }
    const sum = lines.reduce((s, l) => s + Math.max(0, l.total_amount), 0);
    const scale = sum > 0 && sum !== o.amount ? o.amount / sum : 1;
    const day = localDate(new Date(o.created_at), timezone);
    const m = days.get(day) ?? new Map<string, TillLine>();
    days.set(day, m);
    for (const l of lines) {
      const name = l.name.trim(), vatRate = lineVatRate(l), k = `${name}|${vatRate}`;
      const cur = m.get(k) ?? { name, qty: 0, grossCents: 0, vatRate };
      cur.qty += Math.max(0, Math.round(l.quantity?.value ?? 0));
      cur.grossCents += Math.round(Math.max(0, l.total_amount) * scale);
      m.set(k, cur);
    }
  }
  return {
    days: [...days].sort(([a], [b]) => a.localeCompare(b)).map(([date, m]) => ({ date, lines: [...m.values()].filter((l) => l.qty > 0) })),
    skipped,
    skippedCents,
  };
}

/** Latest price and VAT rate per product, for adding till products to the menu. */
export function revolutProducts(orders: RevolutPosOrder[]) {
  const out = new Map<string, { name: string; priceCents: number; vatRate: 9 | 23; at: string }>();
  for (const o of orders) {
    if (o.type !== "payment" || o.state !== "completed") continue;
    for (const l of o.line_items ?? []) {
      const name = l.name.trim();
      if (!name || /^(custom amount|discount)$/i.test(name) || l.unit_price_amount <= 0) continue;
      const cur = out.get(name);
      if (!cur || o.created_at > cur.at) out.set(name, { name, priceCents: l.unit_price_amount, vatRate: lineVatRate(l), at: o.created_at });
    }
  }
  return [...out.values()].map(({ at: _at, ...p }) => p);
}

const ALCOHOL = /\b(PINT|HALF|LAGER|ALE|STOUT|IPA|CIDER|GUINNESS|SMITHWICKS|HEINEKEN|COORS|MORETTI|PERONI|CORONA|BULMERS|KOPPARBERG|CARLSBERG|PROSECCO|CHAMPAGNE|WINE|MERLOT|MALBEC|SAUV|SAUVIGNON|PINOT|RIOJA|CHARDONNAY|ROSE|GIN|VODKA|WHISKEY|WHISKY|JAMESON|BUSHMILLS|RUM|BACARDI|BRANDY|HENNESSY|TEQUILA|SAMBUCA|BAILEYS|PORT|COCKTAIL|SPRITZ|APEROL|COOLER|SHOT|JACK)\b/;
const NO_ALCOHOL = /\b0\.0|\bZERO\b|ALCOHOL FREE|\bAF\b|\bGF\b/;
const HOT = /\b(CAPPUCCINO|LATTE|FLAT WHITE|AMERICANO|ESPRESSO|MOCHA|TEA|HOT CHOCOLATE|MACCHIATO|CHAI|SMALL WHITE|LARGE WHITE)\b/;
const FOOD = /\b(TOASTIE|SANDWICH|PIZZA|SCONE|MUFFIN|COOKIE|CAKE|BROWNIE|SOUP|CHIPS|FRIES|BURGER|WRAP|SALAD|CRISPS|PANINI|BREAKFAST|DIP)\b/;

/** A best guess for a till product added to the menu. Managers check it (and the allergens) before showing it to guests. */
export function guessMenuItem(name: string, vatRate: 9 | 23): { station: "bar" | "kitchen"; containsAlcohol: boolean } {
  const N = ` ${words(name).join(" ")} `;
  const alcohol = vatRate === 23 && ALCOHOL.test(N) && !NO_ALCOHOL.test(name.toUpperCase());
  return { station: !alcohol && FOOD.test(N) && !HOT.test(N) ? "kitchen" : "bar", containsAlcohol: alcohol };
}

// ---------------------------------------------------------------- MarketMan

export type MarketmanItem = { ID: number | string; Name: string; CategoryName?: string; BOMPrice?: number; UOMName?: string; IsDeleted?: boolean };

/** Pack size in ml from a name like "GUINNESS KEG 50LT", "GORDON'S GIN 1LT X 12" or "PROSECCO 75cl". */
export function packMl(name: string): number | null {
  const m = name.toUpperCase().match(/(\d+(?:\.\d+)?)\s*(LT|L|CL|ML)\b/);
  if (!m) return null;
  const v = parseFloat(m[1]);
  return Math.round(m[2] === "ML" ? v : m[2] === "CL" ? v * 10 : v * 1000);
}

const NOT_STOCK = new Set(["Linen", "Laundry Service", "Spa Retail"]);

/**
 * A MarketMan inventory item as a Complete stock item. BOMPrice is the cost of one counted unit (a keg,
 * a bottle, a can), ex VAT. Kegs and 70cl+ bottles are tracked in ml so a pint or a measure can be costed.
 */
export function marketmanStock(i: MarketmanItem) {
  if (i.IsDeleted || !i.Name?.trim() || !(Number(i.BOMPrice) > 0) || NOT_STOCK.has(i.CategoryName ?? "")) return null;
  const ml = packMl(i.Name);
  const big = ml !== null && ml >= 700;
  return {
    name: i.Name.trim().slice(0, 120),
    category: (i.CategoryName ?? "").slice(0, 60),
    unit: big ? ("ml" as const) : ("each" as const),
    packSize: big ? ml! : 1,
    packName: big ? (ml! >= 10_000 ? "keg" : "bottle") : "each",
    packCostCents: Math.round(Number(i.BOMPrice) * 100),
  };
}

const SKIP = new Set(["PINT", "BTL", "BOTTLE", "GLASS", "LARGE", "SMALL", "A", "OF", "HALF", "THE", "DOUBLE", "SINGLE", "NR", "ML", "LT", "CL", "LAGER", "ICE", "COLD", "SESSION", "IPA", "AND", "CAN", "BAR"]);
const keyWords = (s: string) => words(s).filter((w) => !SKIP.has(w) && !/^\d+$/.test(w) && w.length > 2);

/** How much of a stock item one sale of a menu item uses: a pint, a measure, a glass, or one bottle/can. */
export function servingFor(menuName: string, stock: { unit: "ml" | "g" | "each"; packSize: number; category: string }): number | null {
  const N = menuName.toUpperCase();
  if (stock.unit === "each") return /^(PINT|HALF|GLASS)\b/.test(N) ? null : 1;
  if (stock.unit !== "ml") return null;
  const serve = /^PINT\b/.test(N) ? 568 : /^HALF\b/.test(N) ? 284 : /GLASS/.test(N) && /PROSECCO|CHAMPAGNE/.test(N) ? 125 : /GLASS/.test(N) ? 187 : /^DOUBLE\b/.test(N) ? 71 : /spirit|liqueur/i.test(stock.category) ? 35 : /^(BTL|BOTTLE)\b/.test(N) && stock.packSize <= 1000 ? stock.packSize : null;
  return serve && serve <= stock.packSize ? serve : null;
}

/**
 * Suggests one recipe line for a menu item from the stock list: every key word of the menu name must be
 * in the stock item's name (shortest name wins), and the costed serving must be under 80% of the price ex VAT.
 */
export function suggestRecipe(menu: { name: string; priceCents: number; vatRate: 9 | 23 }, stock: { id: string; name: string; unit: "ml" | "g" | "each"; packSize: number; packCostCents: number; category: string }[]) {
  const want = keyWords(menu.name);
  if (!want.length) return null;
  // one-word names ("Coke", "Jameson") must be the first word of the stock name, so "Small white" (wine) never matches "SCH WHITE LEMONADE"
  const hits = stock.filter((s) => { const k = keyWords(s.name), have = new Set(k); return want.every((w) => have.has(w)) && (want.length > 1 || k[0] === want[0]); }).sort((a, b) => a.name.length - b.name.length);
  for (const s of hits) {
    const qty = servingFor(menu.name, s);
    if (!qty || !s.packCostCents) continue;
    const cost = (qty * s.packCostCents) / s.packSize, net = (menu.priceCents * 100) / (100 + menu.vatRate);
    if (cost > 0 && cost < 0.8 * net) return { stockItemId: s.id, qty, costCents: Math.round(cost) };
  }
  return null;
}

export class MarketmanClient {
  private token: string | null = null;
  constructor(private apiKey: string, private apiPassword: string, private base = "https://api.marketman.com/v3/buyers") {}
  private async post<T>(path: string, body: unknown): Promise<T> {
    const r = await fetch(`${this.base}/${path}`, { method: "POST", headers: { "Content-Type": "application/json", ...(this.token ? { AUTH_TOKEN: this.token } : {}) }, body: JSON.stringify(body), signal: AbortSignal.timeout(60_000) });
    if (!r.ok) throw new Error(`MarketMan ${path}: HTTP ${r.status}`);
    const j = (await r.json()) as T & { IsSuccess?: boolean; ErrorMessage?: string };
    if (j.IsSuccess === false) throw new Error(`MarketMan ${path}: ${j.ErrorMessage ?? "refused"}`);
    return j;
  }
  async login() {
    const j = await this.post<{ Token: string }>("auth/GetToken", { APIKey: this.apiKey.trim().slice(0, 32), APIPassword: this.apiPassword.trim() });
    this.token = j.Token;
  }
  async buyers() {
    if (!this.token) await this.login();
    return (await this.post<{ Buyers?: { BuyerName: string; Guid: string }[] }>("partneraccounts/GetAuthorisedAccounts", {})).Buyers ?? [];
  }
  async items(buyerGuid: string) {
    if (!this.token) await this.login();
    return (await this.post<{ Items?: MarketmanItem[] }>("inventory/GetInventoryItems", { BuyerGuid: buyerGuid })).Items ?? [];
  }
}

// ---------------------------------------------------------------- Revolut Merchant (read-only)

export class RevolutMerchantClient {
  constructor(private secretKey: string, private base = "https://merchant.revolut.com/api") {}
  /** Orders created since `from`, newest first, paged back by created date. */
  async orders(from: Date, max = 20_000): Promise<RevolutPosOrder[]> {
    const seen = new Map<string, RevolutPosOrder>();
    let to: string | null = null;
    while (seen.size < max) {
      const q = new URLSearchParams({ limit: "100", from_created_date: from.toISOString(), ...(to ? { to_created_date: to } : {}) });
      const r = await fetch(`${this.base}/orders?${q}`, { headers: { Authorization: `Bearer ${this.secretKey}`, "Revolut-Api-Version": "2024-09-01" }, signal: AbortSignal.timeout(60_000) });
      if (!r.ok) throw new Error(`Revolut orders: HTTP ${r.status}`);
      const body = (await r.json()) as { orders?: RevolutPosOrder[] } | RevolutPosOrder[];
      const page = Array.isArray(body) ? body : body.orders ?? [];
      const fresh = page.filter((o) => !seen.has(o.id));
      for (const o of page) seen.set(o.id, o);
      if (!fresh.length || page.length < 100) break;
      to = page[page.length - 1].created_at;
    }
    return [...seen.values()];
  }
}

// ---------------------------------------------------------------- Snapfix

export type SnapfixTask = { uuid: string; title?: string; largeTitle?: string; description?: string; isPriority?: number; priorityLevel?: number; isArchived?: number; status?: { name?: string } | null };

/** Snapfix's colours: Red = to do, Amber = in progress, Green = done. */
export function snapfixTask(t: SnapfixTask, group: string) {
  const title = (t.title || t.largeTitle || "").trim().slice(0, 200);
  if (!title || !t.uuid) return null;
  const c = (t.status?.name ?? "").toLowerCase();
  return {
    externalId: `snapfix:${t.uuid}`,
    title,
    group: group.trim().slice(0, 80),
    status: c === "green" ? ("done" as const) : c === "amber" ? ("doing" as const) : ("open" as const),
    priority: (t.priorityLevel ?? 0) > 0 || t.isPriority ? ("urgent" as const) : ("normal" as const),
  };
}

/** Groups to bring in: names containing any of `include` (case-insensitive), or every group when it's empty. */
export function snapfixGroupsFor(groups: { uuid: string; name: string }[], include: string[]) {
  const inc = include.map((s) => s.trim().toLowerCase()).filter(Boolean);
  return groups.filter((g) => !inc.length || inc.some((s) => g.name.toLowerCase().includes(s)));
}

export class SnapfixClient {
  constructor(private apiKey: string, private base = "https://api.snapfix.com/v1/public") {}
  private async get<T>(path: string, q: Record<string, string>): Promise<T> {
    const r = await fetch(`${this.base}${path}?${new URLSearchParams(q)}`, { headers: { "X-API-Key": this.apiKey, Accept: "application/json" }, signal: AbortSignal.timeout(60_000) });
    const j = (await r.json().catch(() => ({}))) as { status?: string; message?: string; data?: T };
    if (!r.ok || j.status !== "success" || !j.data) throw new Error(`Snapfix ${path}: ${j.message ?? `HTTP ${r.status}`}`);
    return j.data;
  }
  async groups() {
    return (await this.get<{ groups: { uuid: string; name: string }[] }>("/groups", { limit: "100" })).groups;
  }
  async tasks(group: string, updatedSince: string, page = 0) {
    return (await this.get<{ tasks: SnapfixTask[]; pagination?: { lastPage?: number } }>("/tasks", { group, limit: "100", offset: String(page * 100), normalTasks: "true", updatedSince, sortBy: "modified", orderBy: "desc" })).tasks;
  }
}
