import "server-only";
import { MarketmanClient, revolutPosDays, revolutProducts, RevolutMerchantClient, SnapfixClient, snapfixGroupsFor, snapfixTask, bankCredits, compareTakings, localDate, matchPayouts, HubspotClient, mewsItems, MewsClient, mewsStays, myposDayTotals, MyposReportsClient, RevolutBusinessClient, TRYBE_BASE, TrybeClient, trybeBooking, WooClient, type MewsConfig, type PayoutMatch } from "@round/core";
import { connection, dayCardTakings, importWooOrder, orderWithLines, savePartnerBooking } from "@round/db/connect";
import { recordSync } from "@round/db/integrations";
import { addTillProducts, saveExternalFixTasks, saveMarketmanStock, saveTillDays } from "@round/db/feeds";
import { syncStays } from "@round/db/rooms";
import { crmContacts, guestCrmVenues } from "@round/db/experience";
import { importLines } from "@round/db/ledger";
import type { Venue } from "@round/db/services";
import { secretsKey } from "./server";

const dayBefore = (venue: Venue, n: number) => localDate(new Date(Date.now() - n * 86_400_000), venue.timezone);

/** Catches shop orders a webhook missed: paid orders from the last two days. */
export async function backfillWoo(venue: Venue) {
  const c = await connection<{ store: string }>(venue, "woocommerce", secretsKey());
  if (!c?.secrets.consumerKey || !c.secrets.consumerSecret) return { result: "not_set_up" as const };
  const today = localDate(new Date(), venue.timezone);
  try {
    const woo = new WooClient(c.config.store, c.secrets.consumerKey, c.secrets.consumerSecret);
    let imported = 0;
    for (let page = 1; page <= 10; page++) {
      const orders = await woo.paidOrders(new Date(Date.now() - 2 * 86_400_000).toISOString(), page);
      for (const o of orders) if ((await importWooOrder(venue, o)) === "imported") imported++;
      if (orders.length < 50) break;
    }
    await recordSync(venue, "woocommerce", today, imported ? "done" : "nothing", imported ? `${imported} orders` : null, null);
    return { result: "done" as const, imported };
  } catch (e) {
    await recordSync(venue, "woocommerce", today, "error", null, String(e instanceof Error ? e.message : e).slice(0, 500));
    return { result: "error" as const, error: String(e) };
  }
}

/** Pulls spa and activity bookings for the next two weeks (webhooks keep them current in between). */
export async function pullTrybe(venue: Venue) {
  const c = await connection<{ siteId: string; playground?: boolean }>(venue, "trybe", secretsKey());
  if (!c?.secrets.token || !c.config.siteId) return { result: "not_set_up" as const };
  const today = localDate(new Date(), venue.timezone);
  try {
    const api = new TrybeClient(c.secrets.token, c.config.playground ? TRYBE_BASE.playground : TRYBE_BASE.production);
    const from = new Date(Date.now() - 86_400_000), to = new Date(Date.now() + 14 * 86_400_000);
    let n = 0;
    for (let page = 1; page <= 20; page++) {
      const r = await api.orders(c.config.siteId, from, to, page);
      for (const o of r.data ?? []) {
        await savePartnerBooking(venue, trybeBooking(o));
        n++;
      }
      if (!r.meta?.last_page || page >= r.meta.last_page) break;
    }
    await recordSync(venue, "trybe", today, n ? "done" : "nothing", n ? `${n} bookings` : null, null);
    return { result: "done" as const, bookings: n };
  } catch (e) {
    await recordSync(venue, "trybe", today, "error", null, String(e instanceof Error ? e.message : e).slice(0, 500));
    return { result: "error" as const, error: String(e) };
  }
}

/**
 * Brings Mews bookings from yesterday to four weeks ahead into the front desk (every 15 minutes, or
 * "Sync from Mews"). Only for hotels; rooms are matched by name.
 */
export async function pullMewsStays(venue: Venue) {
  if (venue.kind !== "hotel") return { result: "not_set_up" as const };
  const c = await connection<MewsConfig>(venue, "mews", secretsKey());
  if (!c?.secrets.clientToken || !c.secrets.accessToken) return { result: "not_set_up" as const };
  const api = new MewsClient({ platform: c.config.platform, clientToken: c.secrets.clientToken, accessToken: c.secrets.accessToken });
  const data = await api.reservations(new Date(Date.now() - 86_400_000), new Date(Date.now() + 28 * 86_400_000));
  const { stays, unassigned } = mewsStays(data, venue.timezone);
  return { result: "done" as const, unassigned, ...(await syncStays(venue, "mews", stays)) };
}

/**
 * Posts a room charge to Mews: finds the guest checked in to that room and adds the order to their bill,
 * one item per line with the right VAT code. False if Mews isn't set up (the generic PMS address is used).
 */
export async function chargeRoomInMews(venue: Venue, orderId: string, roomNumber: string): Promise<boolean> {
  const c = await connection<MewsConfig>(venue, "mews", secretsKey());
  if (!c?.secrets.clientToken || !c.secrets.accessToken) return false;
  const day = localDate(new Date(), venue.timezone);
  try {
    const r = await orderWithLines(venue, orderId);
    if (!r) throw new Error("Order not found");
    const api = new MewsClient({ platform: c.config.platform, clientToken: c.secrets.clientToken, accessToken: c.secrets.accessToken });
    const stay = await api.inHouse(roomNumber);
    if (!stay) throw new Error(`No guest checked in to room ${roomNumber} in Mews: post order #${r.order.number} by hand`);
    const items = mewsItems(r.lines.map((l) => ({ name: l.name, qty: l.qty, grossCents: l.grossCents, vatRate: l.vatRate as 9 | 23 })), c.config);
    const id = await api.addOrder({ serviceId: c.config.serviceId, accountId: stay.accountId, reservationId: stay.reservationId, items, notes: `${venue.name} order #${r.order.number}` });
    await recordSync(venue, "mews", day, "done", id, null);
    return true;
  } catch (e) {
    await recordSync(venue, "mews", day, "error", null, String(e instanceof Error ? e.message : e).slice(0, 500));
    return true; // handled: the failure raises a manager alert rather than falling back
  }
}

/**
 * Checks the last 10 trading days' card money landed in the venue's Revolut Business account.
 * A day whose payout hasn't arrived within 4 days is recorded as an error (which alerts managers).
 */
export async function reconcileRevolutBusiness(venue: Venue): Promise<PayoutMatch[] | { error: string }> {
  const c = await connection<{ env: "production" | "sandbox"; clientId: string; issuer: string; maxFeePct?: number }>(venue, "revolut_business", secretsKey());
  if (!c?.secrets.privateKey || !c.secrets.refreshToken) return { error: "Not set up" };
  try {
    const api = new RevolutBusinessClient({ env: c.config.env, clientId: c.config.clientId, issuer: c.config.issuer, privateKey: c.secrets.privateKey, refreshToken: c.secrets.refreshToken });
    const credits = bankCredits(await api.transactions(new Date(Date.now() - 16 * 86_400_000), new Date()), venue.timezone);
    const days = [];
    for (let n = 10; n >= 1; n--) {
      const date = dayBefore(venue, n);
      days.push({ date, expectedCents: (await dayCardTakings(venue, date)).totalCents });
    }
    const matches = matchPayouts(days, credits, localDate(new Date(), venue.timezone), { maxFee: (c.config.maxFeePct ?? 3) / 100 });
    for (const m of matches) {
      if (m.status === "matched") await recordSync(venue, "revolut_business", m.date, "done", `${m.credit!.id}|${m.credit!.cents}|${m.expectedCents}`, null); // the books read received and takings from here
      if (m.status === "missing") await recordSync(venue, "revolut_business", m.date, "error", null, `No payout found for €${(m.expectedCents / 100).toFixed(2)} of card takings`);
    }
    return matches;
  } catch (e) {
    await recordSync(venue, "revolut_business", dayBefore(venue, 1), "error", null, String(e instanceof Error ? e.message : e).slice(0, 500));
    return { error: String(e instanceof Error ? e.message : e) };
  }
}

/** Compares yesterday's myPOS card takings in Complete with myPOS's own transaction report. */
export async function reconcileMypos(venue: Venue, date = dayBefore(venue, 1)) {
  const c = await connection<{ env: "production" | "sandbox" }>(venue, "mypos_reports", secretsKey());
  if (!c?.secrets.clientId || !c.secrets.clientSecret || !c.secrets.apiKey) return { result: "not_set_up" as const };
  try {
    const api = new MyposReportsClient({ env: c.config.env, clientId: c.secrets.clientId, clientSecret: c.secrets.clientSecret, apiKey: c.secrets.apiKey });
    const rows = await api.transactions(date, date);
    const theirs = myposDayTotals(rows, venue.timezone).get(date) ?? 0;
    const ours = (await dayCardTakings(venue, date)).myposCents;
    const cmp = compareTakings(ours, theirs);
    const eur = (x: number) => `€${(x / 100).toFixed(2)}`;
    await recordSync(venue, "mypos", date, cmp.ok ? (ours || theirs ? "done" : "nothing") : "error", cmp.ok ? `${eur(theirs)} matches` : null, cmp.ok ? null : `myPOS shows ${eur(theirs)}, Complete ${eur(ours)} (difference ${eur(cmp.diffCents)})`);
    return { result: cmp.ok ? ("match" as const) : ("mismatch" as const), oursCents: ours, theirsCents: theirs };
  } catch (e) {
    await recordSync(venue, "mypos", date, "error", null, String(e instanceof Error ? e.message : e).slice(0, 500));
    return { result: "error" as const, error: String(e instanceof Error ? e.message : e) };
  }
}

/** Daily: the Revolut Business account's own transactions into Books, then automatic reconciliation. */
export async function feedRevolutBusiness(venue: Venue) {
  const c = await connection<{ env: "production" | "sandbox"; clientId: string; issuer: string }>(venue, "revolut_business", secretsKey());
  if (!c?.secrets.privateKey || !c.secrets.refreshToken) return { result: "not_set_up" as const };
  const api = new RevolutBusinessClient({ env: c.config.env, clientId: c.config.clientId, issuer: c.config.issuer, privateKey: c.secrets.privateKey, refreshToken: c.secrets.refreshToken });
  const txns = await api.transactions(new Date(Date.now() - 10 * 86_400_000), new Date());
  const lines = txns
    .filter((t) => t.state === "completed")
    .flatMap((t) => (t.legs ?? []).filter((l) => l.currency === "EUR" && l.amount).map((l) => ({ externalId: `rb:${t.id}:${l.account_id}`, date: localDate(new Date(t.completed_at ?? t.created_at), venue.timezone), amountCents: Math.round(l.amount * 100), description: String(l.description ?? t.reference ?? "").slice(0, 200) })));
  const r = await importLines(venue, "revolut_business", lines);
  return { result: "done" as const, ...r };
}

/** Nightly: opted-in guests and consented enquiries to the venue's HubSpot, upserted by email. */
export async function pushHubspot(venue: Venue) {
  const c = await connection(venue, "hubspot", secretsKey());
  if (!c?.secrets.token) return { result: "not_set_up" as const };
  const day = localDate(new Date(), venue.timezone);
  try {
    const n = await new HubspotClient(c.secrets.token).upsert(await crmContacts(venue));
    await recordSync(venue, "hubspot", day, n ? "done" : "nothing", n ? `${n} contacts` : null, null);
    return { result: "done" as const, contacts: n };
  } catch (e) {
    await recordSync(venue, "hubspot", day, "error", null, String(e instanceof Error ? e.message : e).slice(0, 500));
    return { result: "error" as const, error: String(e) };
  }
}

/** Takes a guest out of every venue CRM they were sent to (consent withdrawn or account deleted). Call before wiping their email. */
export async function forgetInHubspot(customerId: string) {
  const { email, venues } = await guestCrmVenues(customerId);
  for (const v of email ? venues : []) {
    const c = await connection(v, "hubspot", secretsKey()).catch(() => null);
    if (c?.secrets.token) await new HubspotClient(c.secrets.token).remove(email).catch((e) => console.warn(`hubspot forget ${v.slug}`, e instanceof Error ? e.message : e));
  }
}


const fail = async (venue: Venue, target: "revolut_pos" | "marketman" | "snapfix", day: string, e: unknown) => {
  const error = String(e instanceof Error ? e.message : e).slice(0, 500);
  await recordSync(venue, target, day, "error", null, error);
  return { result: "error" as const, error };
};

/**
 * Nightly: counter sales from Revolut's own till for the last `days` days, one till import per trading
 * day (replacing that day). New products are added to the menu hidden, so stock and profit cover them.
 * Read-only: the secret key is only used to list orders.
 */
export async function pullRevolutPos(venue: Venue, days = 3) {
  const c = await connection(venue, "revolut_pos", secretsKey());
  if (!c?.secrets.secretKey) return { result: "not_set_up" as const };
  const today = localDate(new Date(), venue.timezone);
  try {
    const orders = await new RevolutMerchantClient(c.secrets.secretKey).orders(new Date(Date.now() - days * 86_400_000));
    const menu = await addTillProducts(venue, revolutProducts(orders));
    const r = revolutPosDays(orders, venue.timezone);
    const saved = await saveTillDays(venue, r.days, "revolut_pos");
    const note = `${saved.days} days, ${menu.added} new products${r.skipped ? `, ${r.skipped} custom amounts left out` : ""}`;
    await recordSync(venue, "revolut_pos", today, saved.days ? "done" : "nothing", note, null);
    return { result: "done" as const, ...saved, added: menu.added, skipped: r.skipped, skippedCents: r.skippedCents };
  } catch (e) {
    return fail(venue, "revolut_pos", today, e);
  }
}

/** Nightly: MarketMan pack costs into stock items, and suggested recipes for menu items without one. */
export async function pullMarketman(venue: Venue) {
  const c = await connection<{ buyer?: string }>(venue, "marketman", secretsKey());
  if (!c?.secrets.apiKey || !c.secrets.apiPassword) return { result: "not_set_up" as const };
  const today = localDate(new Date(), venue.timezone);
  try {
    const mm = new MarketmanClient(c.secrets.apiKey, c.secrets.apiPassword);
    const buyers = await mm.buyers();
    const b = buyers.find((x) => c.config.buyer && x.BuyerName.toLowerCase().includes(String(c.config.buyer).toLowerCase())) ?? (buyers.length === 1 ? buyers[0] : null);
    if (!b) throw new Error(buyers.length ? `Choose the MarketMan account: ${buyers.map((x) => x.BuyerName).join(", ")}` : "No MarketMan account visible to this key");
    const r = await saveMarketmanStock(venue, await mm.items(b.Guid));
    await recordSync(venue, "marketman", today, r.created + r.updated + r.recipes ? "done" : "nothing", `${r.created} new, ${r.updated} new prices, ${r.recipes} recipes suggested`, null);
    return { result: "done" as const, ...r };
  } catch (e) {
    return fail(venue, "marketman", today, e);
  }
}

/** Every 30 minutes: Snapfix tasks changed in the last month, from the groups this venue picked. */
export async function pullSnapfix(venue: Venue) {
  const c = await connection<{ groups?: string }>(venue, "snapfix", secretsKey());
  if (!c?.secrets.apiKey) return { result: "not_set_up" as const };
  const today = localDate(new Date(), venue.timezone);
  try {
    const api = new SnapfixClient(c.secrets.apiKey);
    const since = localDate(new Date(Date.now() - 31 * 86_400_000), venue.timezone);
    const groups = snapfixGroupsFor(await api.groups(), String(c.config.groups ?? "").split(","));
    const tasks = [];
    for (const g of groups)
      for (let page = 0; page < 5; page++) {
        const batch = await api.tasks(g.uuid, since, page);
        tasks.push(...batch.map((x) => snapfixTask(x, g.name)).filter((x): x is NonNullable<typeof x> => !!x));
        if (batch.length < 100) break;
      }
    const r = await saveExternalFixTasks(venue, tasks);
    await recordSync(venue, "snapfix", today, r.added + r.updated ? "done" : "nothing", `${r.added} new, ${r.updated} updated`, null);
    return { result: "done" as const, ...r };
  } catch (e) {
    return fail(venue, "snapfix", today, e);
  }
}

/** Tries a connection with the venue's saved keys, without changing anything. */
export async function testConnection(venue: Venue, kind: "woocommerce" | "trybe" | "mews" | "revolut_business" | "mypos_reports" | "hubspot" | "revolut_pos" | "marketman" | "snapfix"): Promise<{ ok: boolean; detail: string }> {
  const key = secretsKey();
  const c = await connection<Record<string, unknown>>(venue, kind, key);
  if (!c) return { ok: false, detail: "Not set up yet" };
  const s = c.secrets, cfg = c.config;
  try {
    if (kind === "woocommerce") {
      const n = (await new WooClient(String(cfg.store), s.consumerKey, s.consumerSecret).paidOrders(new Date(Date.now() - 86_400_000).toISOString())).length;
      return { ok: true, detail: `Shop reached: ${n} paid orders in the last day` };
    }
    if (kind === "revolut_pos") {
      const n = (await new RevolutMerchantClient(s.secretKey).orders(new Date(Date.now() - 86_400_000), 100)).length;
      return { ok: true, detail: `Revolut accepted the key: ${n} orders in the last day` };
    }
    if (kind === "marketman") {
      const b = await new MarketmanClient(s.apiKey, s.apiPassword).buyers();
      return { ok: true, detail: `MarketMan: ${b.map((x) => x.BuyerName).join(", ") || "no accounts"}` };
    }
    if (kind === "snapfix") {
      const g = await new SnapfixClient(s.apiKey).groups();
      return { ok: true, detail: `Snapfix: ${g.length} groups` };
    }
    if (kind === "hubspot") {
      await new HubspotClient(s.token).ping();
      return { ok: true, detail: "HubSpot accepted the token" };
    }
    if (kind === "trybe") {
      await new TrybeClient(s.token, cfg.playground ? TRYBE_BASE.playground : TRYBE_BASE.production).tokenInfo();
      return { ok: true, detail: "Trybe accepted the token" };
    }
    if (kind === "mews") {
      await new MewsClient({ platform: cfg.platform as "demo" | "production", clientToken: s.clientToken, accessToken: s.accessToken }).inHouse("__complete_test__");
      return { ok: true, detail: "Mews accepted the tokens" };
    }
    if (kind === "revolut_business") {
      const accts = await new RevolutBusinessClient({ env: cfg.env as "production" | "sandbox", clientId: String(cfg.clientId), issuer: String(cfg.issuer), privateKey: s.privateKey, refreshToken: s.refreshToken }).accounts();
      return { ok: true, detail: `Revolut Business: ${accts.length} accounts visible` };
    }
    await new MyposReportsClient({ env: cfg.env as "production" | "sandbox", clientId: s.clientId, clientSecret: s.clientSecret, apiKey: s.apiKey }).token();
    return { ok: true, detail: "myPOS issued a token" };
  } catch (e) {
    return { ok: false, detail: String(e instanceof Error ? e.message : e).slice(0, 300) };
  }
}
