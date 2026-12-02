import { vatFromGross, type VatRate } from "./money";

export type Station = "bar" | "kitchen";
export type Channel = "table" | "collect" | "counter" | "delivery";

export interface PricedMenuItem {
  id: string;
  name: string;
  priceCents: number;
  vatRate: VatRate;
  station: Station;
  containsAlcohol: boolean;
  availableForCollect: boolean;
  active: boolean;
  soldOut: boolean;
  externalItemId?: string | null;
  /** priced choices, e.g. Milk (Oat +40c), Cooking (required), Extras (up to 3) */
  options?: OptionGroup[];
}

export interface OptionGroup { name: string; required?: boolean; max?: number; choices: { name: string; priceCents: number }[] }

export interface CartRequestLine {
  menuItemId: string;
  qty: number;
  /** chosen options as "Group: Choice" */
  options?: string[];
}

export interface PricedLine {
  menuItem: PricedMenuItem;
  /** the item's name with its options, as dockets and receipts show it */
  name?: string;
  options?: string[];
  qty: number;
  unitPriceCents: number;
  grossCents: number;
  vatRate: VatRate;
  vatCents: number;
}

export interface PricedCart {
  lines: PricedLine[];
  grossCents: number;
  vat9Cents: number;
  vat23Cents: number;
  containsAlcohol: boolean;
}

export class CartError extends Error {}

export const MAX_QTY_PER_LINE = 20;

/**
 * Prices a cart from the venue's menu. The client only sends item IDs and
 * quantities; every price comes from `menu`, never from the request.
 */
/**
 * Checks a line's options against the item's groups and prices them: every choice must exist, required
 * groups need one, and no group goes over its maximum (1 unless set). Returns the choices in menu order.
 */
export function priceOptions(item: PricedMenuItem, chosen: string[] = []) {
  const groups = item.options ?? [];
  const want = [...new Set(chosen.map((c) => c.trim()).filter(Boolean))];
  const picked: { group: string; choice: string; priceCents: number }[] = [];
  for (const key of want) {
    const [g, ...rest] = key.split(":");
    const group = groups.find((x) => x.name === g.trim());
    const choice = group?.choices.find((c) => c.name === rest.join(":").trim());
    if (!group || !choice) throw new CartError(`${item.name}: that option isn't available`);
    picked.push({ group: group.name, choice: choice.name, priceCents: choice.priceCents });
  }
  for (const g of groups) {
    const n = picked.filter((p) => p.group === g.name).length;
    if (g.required && n === 0) throw new CartError(`${item.name}: choose ${g.name.toLowerCase()}`);
    if (n > (g.max ?? 1)) throw new CartError(`${item.name}: up to ${g.max ?? 1} ${g.name.toLowerCase()}`);
  }
  const order = (p: { group: string; choice: string }) => groups.findIndex((g) => g.name === p.group) * 100 + groups.find((g) => g.name === p.group)!.choices.findIndex((c) => c.name === p.choice);
  picked.sort((a, b) => order(a) - order(b));
  return { picked, extraCents: picked.reduce((s, p) => s + p.priceCents, 0), keys: picked.map((p) => `${p.group}: ${p.choice}`), label: picked.map((p) => p.choice).join(", ") };
}

export function priceCart(menu: Map<string, PricedMenuItem>, request: CartRequestLine[], channel: Channel): PricedCart {
  if (request.length === 0) throw new CartError("Cart is empty");
  // The same item with the same options is one line; different options are separate lines.
  const merged = new Map<string, { menuItemId: string; qty: number; options: string[] }>();
  for (const { menuItemId, qty, options } of request) {
    if (!Number.isInteger(qty) || qty < 1) throw new CartError("Invalid quantity");
    const opts = [...new Set((options ?? []).map(String))].sort();
    const k = `${menuItemId}|${opts.join("|")}`;
    merged.set(k, { menuItemId, qty: (merged.get(k)?.qty ?? 0) + qty, options: opts });
  }

  const lines: PricedLine[] = [];
  for (const { menuItemId, qty, options } of merged.values()) {
    const item = menu.get(menuItemId);
    if (!item || !item.active) throw new CartError("Item not available");
    if (item.soldOut) throw new CartError(`${item.name} is sold out`);
    if (qty > MAX_QTY_PER_LINE) throw new CartError(`Too many of ${item.name}`);
    if (channel === "collect" && (item.station !== "bar" || !item.availableForCollect)) {
      throw new CartError(`${item.name} can't be collected at the bar`);
    }
    const opt = priceOptions(item, options);
    const unit = item.priceCents + opt.extraCents;
    const grossCents = unit * qty;
    lines.push({
      menuItem: item,
      name: opt.label ? `${item.name} (${opt.label})` : item.name,
      options: opt.keys,
      qty,
      unitPriceCents: unit,
      grossCents,
      vatRate: item.vatRate,
      vatCents: vatFromGross(grossCents, item.vatRate),
    });
  }

  return {
    lines,
    grossCents: lines.reduce((s, l) => s + l.grossCents, 0),
    vat9Cents: lines.filter((l) => l.vatRate === 9).reduce((s, l) => s + l.vatCents, 0),
    vat23Cents: lines.filter((l) => l.vatRate === 23).reduce((s, l) => s + l.vatCents, 0),
    containsAlcohol: lines.some((l) => l.menuItem.containsAlcohol),
  };
}

/** Splits a priced cart into one group of lines per station (one docket each). */
export function splitByStation(lines: PricedLine[]): Map<Station, PricedLine[]> {
  const out = new Map<Station, PricedLine[]>();
  for (const l of lines) {
    const list = out.get(l.menuItem.station) ?? [];
    list.push(l);
    out.set(l.menuItem.station, list);
  }
  return out;
}

export function ageOn(dateOfBirth: string, today: Date): number {
  const [y, m, d] = dateOfBirth.split("-").map(Number);
  let age = today.getUTCFullYear() - y;
  const beforeBirthday = today.getUTCMonth() + 1 < m || (today.getUTCMonth() + 1 === m && today.getUTCDate() < d);
  if (beforeBirthday) age--;
  return age;
}

/**
 * Options as a manager types them, one group per line:
 *   Milk: Oat +0.40, Soy +0.40
 *   Cooking*: Rare, Medium, Well done        (* = must choose)
 *   Extras (up to 3): Extra shot +0.50, Syrup +0.50
 */
export function parseOptions(text: string): OptionGroup[] {
  const groups: OptionGroup[] = [];
  for (const raw of text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)) {
    const i = raw.indexOf(":");
    if (i < 1) throw new CartError(`"${raw.slice(0, 40)}": write it as Group: Choice, Choice +0.50`);
    let head = raw.slice(0, i).trim();
    const required = head.endsWith("*");
    if (required) head = head.slice(0, -1).trim();
    const m = head.match(/^(.*?)\s*\(up to (\d+)\)$/i);
    const name = (m ? m[1] : head).slice(0, 30);
    const max = m ? Number(m[2]) : 1;
    const choices = raw.slice(i + 1).split(",").map((c) => c.trim()).filter(Boolean).map((c) => {
      const p = c.match(/^(.*?)\s*\+\s*€?\s*(\d+(?:\.\d{1,2})?)$/);
      const cname = (p ? p[1] : c).trim().slice(0, 30);
      if (!cname || cname.includes(":")) throw new CartError(`Check the choice "${c}"`);
      return { name: cname, priceCents: p ? Math.round(Number(p[2].replace(",", ".")) * 100) : 0 };
    });
    if (!name || !choices.length) throw new CartError(`"${raw.slice(0, 40)}" needs a group name and at least one choice`);
    if (new Set(choices.map((c) => c.name.toLowerCase())).size !== choices.length) throw new CartError(`${name}: a choice is listed twice`);
    if (groups.some((g) => g.name.toLowerCase() === name.toLowerCase())) throw new CartError(`${name} is listed twice`);
    if (max < 1 || max > choices.length) throw new CartError(`${name}: "up to" must be between 1 and ${choices.length}`);
    groups.push({ name, ...(required ? { required: true } : {}), ...(max > 1 ? { max } : {}), choices });
  }
  if (groups.length > 8) throw new CartError("Up to 8 option groups per item");
  return groups;
}

/** The text a manager edits, from the stored groups. */
export function optionsText(groups: OptionGroup[] = []) {
  return groups.map((g) => `${g.name}${g.max && g.max > 1 ? ` (up to ${g.max})` : ""}${g.required ? "*" : ""}: ${g.choices.map((c) => (c.priceCents ? `${c.name} +${(c.priceCents / 100).toFixed(2)}` : c.name)).join(", ")}`).join("\n");
}
