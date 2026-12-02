import { guessMenuItem, marketmanStock, suggestRecipe, type MarketmanItem, type TillLine } from "@round/core";
import { and, eq, inArray, isNotNull } from "drizzle-orm";
import { withTenant } from "./index";
import { importTillSales, setRecipe } from "./inventory";
import * as t from "./schema";
import type { Venue } from "./services";

/**
 * Data pulled read-only from a venue's other systems (Revolut POS, MarketMan, Snapfix).
 * The pulling happens in apps/web/lib/connect.ts; this file only saves what came back.
 */

const TILL_CATEGORY = "Till products";

/**
 * Till products that aren't on the menu yet are added hidden (active = false), in a "Till products"
 * category, so stock, recipes and profit work for them. A manager declares the allergens before
 * switching one on for guests.
 */
export async function addTillProducts(venue: Venue, products: { name: string; priceCents: number; vatRate: 9 | 23 }[]) {
  if (!products.length) return { added: 0, repriced: 0 };
  return withTenant(venue.tenantId, async (tx) => {
    const menu = await tx.select().from(t.menuItem).where(eq(t.menuItem.venueId, venue.id));
    const byName = new Map(menu.flatMap((m) => [[m.name.trim().toLowerCase(), m] as const, ...(m.externalItemId ? [[m.externalItemId.trim().toLowerCase(), m] as const] : [])]));
    const fresh = products.filter((p) => !byName.has(p.name.trim().toLowerCase()));
    let repriced = 0;
    // a hidden till product follows the till's price; a menu item staff look after keeps theirs
    for (const p of products) {
      const m = byName.get(p.name.trim().toLowerCase());
      if (m && !m.active && m.externalItemId === p.name && (m.priceCents !== p.priceCents || m.vatRate !== p.vatRate)) {
        await tx.update(t.menuItem).set({ priceCents: p.priceCents, vatRate: p.vatRate }).where(eq(t.menuItem.id, m.id));
        repriced++;
      }
    }
    if (!fresh.length) return { added: 0, repriced };
    let [cat] = await tx.select().from(t.menuCategory).where(and(eq(t.menuCategory.venueId, venue.id), eq(t.menuCategory.name, TILL_CATEGORY)));
    if (!cat) [cat] = await tx.insert(t.menuCategory).values({ tenantId: venue.tenantId, venueId: venue.id, name: TILL_CATEGORY, sort: 999 }).returning();
    await tx.insert(t.menuItem).values(
      fresh.map((p, i) => ({
        tenantId: venue.tenantId,
        venueId: venue.id,
        categoryId: cat.id,
        name: p.name.trim().slice(0, 120),
        priceCents: p.priceCents,
        vatRate: p.vatRate,
        ...guessMenuItem(p.name, p.vatRate),
        active: false,
        externalItemId: p.name,
        sort: 1000 + i,
      })),
    );
    return { added: fresh.length, repriced };
  });
}

/** One till import per trading day (re-importing a day replaces it, so this is safe to run every night). */
export async function saveTillDays(venue: Venue, days: { date: string; lines: TillLine[] }[], source: string) {
  let unmatched = 0;
  for (const d of days) {
    const r = await importTillSales(venue, null, d.date, d.lines, source);
    unmatched += r.unmatched.length;
  }
  return { days: days.length, unmatched };
}

/**
 * MarketMan items become stock items (matched by name; a new price updates the pack cost), then every
 * menu item without a recipe gets one suggested from the stock list. Recipes staff set are never changed.
 */
export async function saveMarketmanStock(venue: Venue, items: MarketmanItem[]) {
  const rows = items.map(marketmanStock).filter((x): x is NonNullable<typeof x> => !!x);
  const byName = new Map(rows.map((r) => [r.name.toLowerCase(), r]));
  const { created, updated } = await withTenant(venue.tenantId, async (tx) => {
    const have = new Map((await tx.select().from(t.stockItem).where(eq(t.stockItem.venueId, venue.id))).map((s) => [s.name.toLowerCase(), s]));
    let created = 0, updated = 0;
    for (const r of byName.values()) {
      const s = have.get(r.name.toLowerCase());
      if (!s) {
        await tx.insert(t.stockItem).values({ ...r, tenantId: venue.tenantId, venueId: venue.id });
        created++;
      } else if (s.packCostCents !== r.packCostCents && s.unit === r.unit && s.packSize === r.packSize) {
        await tx.update(t.stockItem).set({ packCostCents: r.packCostCents }).where(eq(t.stockItem.id, s.id));
        updated++;
      }
    }
    return { created, updated };
  });
  const recipes = await suggestRecipes(venue);
  return { created, updated, recipes };
}

/** Adds a suggested recipe to each menu item that has none. */
export async function suggestRecipes(venue: Venue) {
  const { menu, stock, withRecipe } = await withTenant(venue.tenantId, async (tx) => ({
    menu: await tx.select().from(t.menuItem).where(eq(t.menuItem.venueId, venue.id)),
    stock: await tx.select().from(t.stockItem).where(and(eq(t.stockItem.venueId, venue.id), eq(t.stockItem.active, true))),
    withRecipe: new Set((await tx.select({ id: t.recipeLine.menuItemId }).from(t.recipeLine).where(eq(t.recipeLine.venueId, venue.id))).map((r) => r.id)),
  }));
  let n = 0;
  for (const m of menu) {
    if (withRecipe.has(m.id)) continue;
    const s = suggestRecipe({ name: m.name, priceCents: m.priceCents, vatRate: m.vatRate }, stock);
    if (s) {
      await setRecipe(venue, m.id, [{ stockItemId: s.stockItemId, qty: s.qty }]);
      n++;
    }
  }
  return n;
}

/**
 * Snapfix tasks into the Fix list, matched by Snapfix's id. Snapfix stays the source of status, title
 * and priority for these; a new task already done in Snapfix isn't added.
 */
export async function saveExternalFixTasks(venue: Venue, tasks: { externalId: string; title: string; group: string; status: "open" | "doing" | "done"; priority: "urgent" | "normal" }[]) {
  if (!tasks.length) return { added: 0, updated: 0 };
  return withTenant(venue.tenantId, async (tx) => {
    const ids = tasks.map((x) => x.externalId);
    const have = new Map(
      (await tx.select().from(t.fixTask).where(and(eq(t.fixTask.venueId, venue.id), isNotNull(t.fixTask.externalId), inArray(t.fixTask.externalId, ids)))).map((r) => [r.externalId!, r]),
    );
    let added = 0, updated = 0;
    for (const x of tasks) {
      const r = have.get(x.externalId);
      const source = `Snapfix · ${x.group}`.slice(0, 80);
      if (!r) {
        if (x.status === "done") continue;
        await tx.insert(t.fixTask).values({ tenantId: venue.tenantId, venueId: venue.id, title: x.title, priority: x.priority, status: x.status, reporterName: source, externalId: x.externalId });
        added++;
      } else if (r.status !== x.status || r.title !== x.title || r.priority !== x.priority) {
        await tx
          .update(t.fixTask)
          .set({ title: x.title, priority: x.priority, status: x.status, updatedAt: new Date(), ...(x.status === "done" && r.status !== "done" ? { doneAt: new Date(), doneBy: "Snapfix" } : {}) })
          .where(eq(t.fixTask.id, r.id));
        updated++;
      }
    }
    return { added, updated };
  });
}
