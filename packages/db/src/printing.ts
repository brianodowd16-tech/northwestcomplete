// Cloud printers (Star CloudPRNT): each printer polls with its secret URL and prints its station's dockets once.
import { docketText } from "@round/core";
import { createHash, randomBytes } from "node:crypto";
import { and, asc, eq, gte, inArray, notExists, sql } from "drizzle-orm";
import { systemDb, withTenant } from "./index";
import * as t from "./schema";
import type { Staff, Venue } from "./services";

const sha = (s: string) => createHash("sha256").update(s).digest("hex");
export class PrintError extends Error {}

/** A manager adds a printer; the URL with its token is shown once, to paste into the printer's CloudPRNT settings. */
export async function addPrinter(venue: Venue, manager: Staff, input: { name: string; station: "bar" | "kitchen" }) {
  if (manager.role !== "admin") throw new PrintError("Only a manager can add printers");
  if (input.station !== "bar" && input.station !== "kitchen") throw new PrintError("Bar or kitchen?");
  const token = randomBytes(24).toString("base64url");
  const [row] = await withTenant(venue.tenantId, (tx) => tx.insert(t.printer).values({ tenantId: venue.tenantId, venueId: venue.id, name: String(input.name ?? "").trim().slice(0, 40) || `${input.station === "bar" ? "Bar" : "Kitchen"} printer`, station: input.station, tokenHash: sha(token) }).returning());
  return { printer: row, token };
}

export async function printers(venue: Venue) {
  return withTenant(venue.tenantId, (tx) => tx.select().from(t.printer).where(and(eq(t.printer.venueId, venue.id), eq(t.printer.active, true))).orderBy(asc(t.printer.createdAt)));
}

export async function removePrinter(venue: Venue, manager: Staff, id: string) {
  if (manager.role !== "admin") throw new PrintError("Only a manager can remove printers");
  await withTenant(venue.tenantId, (tx) => tx.update(t.printer).set({ active: false }).where(and(eq(t.printer.id, id), eq(t.printer.venueId, venue.id))));
}

async function printerByToken(token: string) {
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) return null;
  const [p] = await systemDb().select().from(t.printer).where(and(eq(t.printer.tokenHash, sha(token)), eq(t.printer.active, true)));
  return p ?? null;
}

/** The next docket this printer hasn't printed: its station, created since it was added, within the last 12 hours. */
async function nextDocket(p: typeof t.printer.$inferSelect) {
  const since = new Date(Math.max(p.createdAt.getTime(), Date.now() - 12 * 3_600_000));
  return withTenant(p.tenantId, async (tx) => {
    const [d] = await tx.select().from(t.docket).where(and(eq(t.docket.venueId, p.venueId), eq(t.docket.station, p.station), gte(t.docket.createdAt, since),
      notExists(tx.select({ x: sql`1` }).from(t.printLog).where(and(eq(t.printLog.printerId, p.id), eq(t.printLog.docketId, t.docket.id)))))).orderBy(asc(t.docket.createdAt)).limit(1);
    return d ?? null;
  });
}

/** CloudPRNT poll (POST): is there a job? Also marks the printer as seen. */
export async function pollPrinter(token: string) {
  const p = await printerByToken(token);
  if (!p) return null;
  await systemDb().update(t.printer).set({ lastSeenAt: new Date() }).where(eq(t.printer.id, p.id));
  const d = await nextDocket(p);
  return { jobReady: !!d, jobToken: d?.id ?? null };
}

/** CloudPRNT job (GET): the docket as text. */
export async function printJob(token: string, docketId: string) {
  const p = await printerByToken(token);
  if (!p || !/^[0-9a-f-]{36}$/.test(docketId)) return null;
  return withTenant(p.tenantId, async (tx) => {
    const [d] = await tx.select().from(t.docket).where(and(eq(t.docket.id, docketId), eq(t.docket.venueId, p.venueId), eq(t.docket.station, p.station)));
    if (!d) return null;
    const [o] = await tx.select().from(t.orders).where(eq(t.orders.id, d.orderId));
    const [v] = await tx.select({ name: t.venue.name, tz: t.venue.timezone }).from(t.venue).where(eq(t.venue.id, p.venueId));
    const lines = await tx.select().from(t.orderLine).where(and(eq(t.orderLine.orderId, d.orderId), eq(t.orderLine.station, p.station)));
    return docketText({ venue: v.name, station: p.station, orderNumber: o.number, table: o.tableNumber, channel: o.channel, at: d.createdAt, timezone: v.tz, lines, idCheck: d.idCheckRequired && !d.idCheckedAt });
  });
}

/** CloudPRNT confirm (DELETE): printed (or failed: then it's offered again on the next poll). */
export async function confirmPrinted(token: string, docketId: string, ok: boolean) {
  const p = await printerByToken(token);
  if (!p || !ok || !/^[0-9a-f-]{36}$/.test(docketId)) return;
  await withTenant(p.tenantId, (tx) => tx.insert(t.printLog).values({ tenantId: p.tenantId, printerId: p.id, docketId }).onConflictDoNothing());
}

/** Staff reprint a docket: it prints again on the station's printers. */
export async function reprint(venue: Venue, docketId: string) {
  await withTenant(venue.tenantId, async (tx) => {
    const ps = await tx.select({ id: t.printer.id }).from(t.printer).where(eq(t.printer.venueId, venue.id));
    if (ps.length) await tx.delete(t.printLog).where(and(eq(t.printLog.docketId, docketId), inArray(t.printLog.printerId, ps.map((x) => x.id))));
  });
}
