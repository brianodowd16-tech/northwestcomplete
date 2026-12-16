import { createHmac, timingSafeEqual } from "node:crypto";
import type { Feature } from "./features";

/**
 * What Complete sells: Essentials (always included) plus add-on modules, each switching on a set of
 * features. Prices are per venue per month in cents excluding VAT; Irish VAT (23%) is added on top.
 * The 1% app fee on guest app payments is separate (`app_fee_bps`). Change prices here only.
 */
export class PlanError extends Error {}

export const ESSENTIALS = { name: "Essentials", priceCents: 7900, about: "Table ordering and payments, till, bar and kitchen screens, menu, team, reports and integrations" } as const;

export const MODULES = {
  books: { name: "Books", priceCents: 3900, features: ["books", "spending"], about: "Accounts, VAT returns, bank and invoices, kept for you" },
  people: { name: "Rota and payroll", priceCents: 4900, features: ["rota", "payroll"], about: "Rota with working-time checks, pay runs from clock-ins, payslips" },
  hr: { name: "HR and team", priceCents: 2900, features: ["people", "chat"], about: "Hiring, contracts, right to work, leave, team chat" },
  stock: { name: "Stock and waste", priceCents: 2900, features: ["stock"], about: "Stock levels, deliveries, waste, recipes and profit per dish" },
  operations: { name: "Operations", priceCents: 3900, features: ["safety", "maintenance", "knowhow"], about: "Food and fire safety, maintenance, SOPs and audits" },
  hotel: { name: "Hotel suite", priceCents: 9900, features: ["rooms", "functions"], about: "Front desk with PMS link, housekeeping, spa and functions", kinds: ["hotel"] },
  guests: { name: "Guest growth", priceCents: 4900, features: ["experience", "events", "social", "spin", "groups"], about: "Marketing hub, reviews, campaigns, what's on, social, loyalty games" },
  extras: { name: "Music and parties", priceCents: 1900, features: ["songs", "parties"], about: "Paid song requests and party packages with deposits" },
  controls: { name: "Venue controls", priceCents: 1900, features: ["controls"], about: "Lights, heating and music from the staff screens" },
} as const satisfies Record<string, { name: string; priceCents: number; features: readonly Feature[]; about: string; kinds?: readonly string[] }>;
export type PlanModule = keyof typeof MODULES;
export const PLAN_MODULES = Object.keys(MODULES) as PlanModule[];

/** More venues, lower price per venue. */
export const VOLUME_DISCOUNTS = [{ from: 10, pct: 20 }, { from: 3, pct: 10 }] as const;
export const SAAS_VAT_RATE = 23;

export function cleanModules(input: unknown): PlanModule[] {
  const list = Array.isArray(input) ? input : String(input ?? "").split(",");
  const out = [...new Set(list.map((m) => String(m).trim()).filter(Boolean))];
  const bad = out.find((m) => !(m in MODULES));
  if (bad) throw new PlanError(`Unknown module: ${bad.slice(0, 40)}`);
  return out as PlanModule[];
}

/** The features a venue gets for its modules (Essentials features are always on and need no switch). */
export const featuresFor = (modules: PlanModule[]): Feature[] => [...new Set(modules.flatMap((m) => [...MODULES[m].features]))] as Feature[];

/** The modules a venue is using, from its switched-on features (a module counts once any of its features is on). */
export const modulesFor = (features: readonly string[]): PlanModule[] => PLAN_MODULES.filter((m) => MODULES[m].features.some((f) => features.includes(f)));

/** A quote: per-venue and total monthly price ex VAT, the discount, VAT (rounded half-up) and the total to pay. */
export function quote(input: { modules: PlanModule[]; venues: number }) {
  const venues = Number(input.venues);
  if (!Number.isInteger(venues) || venues < 1 || venues > 500) throw new PlanError("Venues must be a whole number from 1 to 500");
  const modules = cleanModules(input.modules);
  const perVenueCents = ESSENTIALS.priceCents + modules.reduce((t, m) => t + MODULES[m].priceCents, 0);
  const discountPct = VOLUME_DISCOUNTS.find((d) => venues >= d.from)?.pct ?? 0;
  const listCents = perVenueCents * venues;
  const discountCents = Math.floor((listCents * discountPct) / 100);
  const monthlyExVatCents = listCents - discountCents;
  const vatCents = Math.floor((monthlyExVatCents * SAAS_VAT_RATE + 50) / 100);
  return {
    modules,
    venues,
    lines: [{ key: "essentials", name: ESSENTIALS.name, cents: ESSENTIALS.priceCents }, ...modules.map((m) => ({ key: m, name: MODULES[m].name, cents: MODULES[m].priceCents }))],
    perVenueCents,
    discountPct,
    discountCents,
    monthlyExVatCents,
    vatCents,
    monthlyIncVatCents: monthlyExVatCents + vatCents,
    /** What one venue's subscription is billed at each month (ex VAT), after the volume discount. */
    perVenueBilledCents: Math.round(monthlyExVatCents / venues),
  };
}

/** The signed part of an invoice's pay-by-card link, so invoice ids can't be guessed into a payment page. */
export const invoicePayToken = (invoiceId: string, secret: string) => createHmac("sha256", secret).update(`invoice-pay:${invoiceId}`).digest("base64url").slice(0, 32);
export function checkInvoicePayToken(invoiceId: string, token: string | null | undefined, secret: string): boolean {
  const want = Buffer.from(invoicePayToken(invoiceId, secret)), got = Buffer.from(String(token ?? ""));
  return got.length === want.length && timingSafeEqual(got, want);
}

/** Complete's company details for terms, invoices and footers. Blanks are filled in before launch. */
export const COMPANY = {
  name: "Northwest Complete Ltd",
  number: "",
  office: "",
  vatNumber: "",
  email: "",
  site: "northwestcomplete.com",
} as const;
