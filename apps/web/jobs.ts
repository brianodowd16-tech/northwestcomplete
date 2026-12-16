// Scheduled background work, run by pg-boss on the app's own Postgres. Schedules
// are stored in the database, so several app instances never run a job twice.
import { syncGoogleReviews } from "./lib/reviews";
import { localDate } from "@round/core";
import { venuesWithMarketing, weeklyRebalance } from "@round/db/marketing";
import { syncHistory, syncSageDay, syncXeroDay, venuesWith } from "@round/db/integrations";
import { reconcilePending, venueById } from "@round/db/services";
import PgBoss from "pg-boss";
import { refreshTopGames } from "./lib/sportsfeed";
import { uploadBizimply } from "./lib/bizimply";
import { backfillWoo, feedRevolutBusiness, pullMarketman, pullMewsStays, pullRevolutPos, pullSnapfix, pushHubspot, pullTrybe, reconcileMypos, reconcileRevolutBusiness } from "./lib/connect";
import { grantMonthlyBonuses } from "@round/db/membership";
import { invoiceAutomation } from "@round/db/ledger";
import { sendDeel } from "./lib/deelsync";
import { healthCheck, monthlyBilling, onboardingNudges, retention } from "./lib/autopilot";
import { sendDueEmails } from "./lib/mail";
import { socialTick } from "./lib/social";
import { sceneTick } from "./lib/controls";
import { liveVenueList, recordError } from "@round/db/platform";
import { ensureStaffUsernames } from "@round/db/admin";
import { sendPayroll } from "./lib/payrollsync";
import { appUrl, providerFor, sageApp, secretsKey, xeroApp } from "./lib/server";

const MINUTE = "every-minute";
const XERO_NIGHTLY = "xero-nightly";
const TOP_GAMES = "top-games";
const PAYROLL = "payroll-send";
const BIZIMPLY = "bizimply-sales";
const PARTNERS = "partner-sync";
const MONEY_CHECK = "money-reconcile";
const MEMBER_BONUS = "member-bonus";
const INVOICES = "books-invoices";
const HEALTH = "venue-health";
const NUDGES = "onboarding-nudges";
const BILLING = "monthly-billing";
const RETENTION = "data-retention";
const SOCIAL = "social-posts";

/** Runs a job, recording any failure for the operator console before pg-boss retries it. */
const tracked = (name: string, fn: () => Promise<unknown>) => async () => {
  try {
    const r = await fn();
    if (r) console.log(`${name}: ${typeof r === "object" ? JSON.stringify(r) : r}`);
  } catch (e) {
    await recordError(e, `job ${name}`);
    throw e;
  }
};

async function reconcile() {
  await reconcilePending(async (venueId) => providerFor(await venueById(venueId)));
}

/** Days to push: yesterday, plus failed days from the past week. */
async function daysToPush(venue: Awaited<ReturnType<typeof venuesWith>>[number], target: "xero" | "sage" | "bizimply") {
  const days = new Set<string>([localDate(new Date(Date.now() - 86_400_000), venue.timezone)]);
  const weekAgo = localDate(new Date(Date.now() - 7 * 86_400_000), venue.timezone);
  for (const h of await syncHistory(venue, target)) if (h.status === "error" && h.businessDate >= weekAgo) days.add(h.businessDate);
  return days;
}

/** Pushes yesterday's sales to Xero and to Sage for every connected venue. */
async function accountsNightly() {
  const key = secretsKey();
  if (!key) return;
  const xero = xeroApp(), sage = sageApp();
  if (xero && !xero.readOnly)
    for (const venue of await venuesWith("xero"))
      for (const day of await daysToPush(venue, "xero")) {
        const result = await syncXeroDay(venue, day, xero, key);
        if (result === "error" || result === "not_mapped") console.warn(`Xero ${venue.slug} ${day}: ${result}`);
      }
  if (sage)
    for (const venue of await venuesWith("sage"))
      for (const day of await daysToPush(venue, "sage")) {
        const result = await syncSageDay(venue, day, sage, key);
        if (result === "error" || result === "not_mapped") console.warn(`Sage ${venue.slug} ${day}: ${result}`);
      }
}

/** Sends each venue's last closed pay period to its payroll (once per period; failures retry next morning). */
async function payrollDaily() {
  for (const venue of await venuesWith("payroll")) {
    const r = await sendPayroll(venue);
    if (r.result === "error") console.warn(`Payroll ${venue.slug} ${r.period?.start}: ${r.error}`);
  }
  for (const venue of await venuesWith("deel")) {
    const r = await sendDeel(venue);
    if (r.result === "error") console.warn(`Deel ${venue.slug} ${r.period?.start}: ${r.error}`);
  }
}

/** Yesterday's sales (and failed days from the past week) to Bizimply's SFTP folder, before its 6.30am pick-up. */
async function bizimplyDaily() {
  for (const venue of await venuesWith("bizimply"))
    for (const day of await daysToPush(venue, "bizimply")) {
      const r = await uploadBizimply(venue, day);
      if (r.result === "error") console.warn(`Bizimply ${venue.slug} ${day}: ${r.error}`);
    }
}

/** Shop orders a webhook missed, and the next two weeks of spa bookings. */
async function partnersHourly() {
  for (const venue of await venuesWith("woocommerce")) if (venue.status === "live") await backfillWoo(venue);
  for (const venue of await venuesWith("trybe")) await pullTrybe(venue);
}

/** Mews bookings into each hotel's front desk. One hotel failing never stops the others. */
async function mewsStaysTick() {
  const failed: string[] = [];
  let n = 0;
  for (const venue of await venuesWith("mews")) {
    const r = await pullMewsStays(venue).catch((e) => { failed.push(`${venue.slug}: ${e instanceof Error ? e.message : e}`); return null; });
    if (r?.result === "done") n += r.added + r.updated;
  }
  if (failed.length) throw new Error(`Mews bookings: ${failed.join("; ").slice(0, 500)}`);
  return `mews bookings: ${n} changed`;
}

/** Card money against myPOS's own report and the payouts in Revolut Business. Mismatches alert managers. */
async function moneyDaily() {
  for (const venue of await venuesWith("mypos_reports")) await reconcileMypos(venue);
  for (const venue of await venuesWith("revolut_business")) {
    await reconcileRevolutBusiness(venue);
    await feedRevolutBusiness(venue).catch((e) => console.warn(`bank feed ${venue.slug}`, e));
  }
}

/** Everything that must run every minute, each tracked on its own so one failure never blocks the others. */
async function everyMinute() {
  const parts: [string, () => Promise<unknown>][] = [["payments", reconcile], ["emails", sendDueEmails], ["scenes", sceneTick]];
  for (const [name, fn] of parts) await tracked(name, fn)().catch(() => {});
}

const DUBLIN = { tz: "Europe/Dublin" };
/** Every scheduled job in one table: queue, cron (Dublin time unless noted), work. */
const SCHEDULE: [string, string, () => Promise<unknown>, { tz: string }?][] = [
  [MINUTE, "* * * * *", everyMinute],
  [SOCIAL, "*/5 * * * *", socialTick],
  [HEALTH, "7 * * * *", healthCheck],
  [XERO_NIGHTLY, "15 3 * * *", accountsNightly, DUBLIN],
  [BIZIMPLY, "35 4 * * *", bizimplyDaily, DUBLIN], // before Bizimply's 6.30am pick-up
  [PARTNERS, "23 * * * *", partnersHourly],
  ["mews-stays", "*/15 * * * *", mewsStaysTick],
  ["hubspot", "25 2 * * *", async () => { let n = 0; for (const v of await venuesWith("hubspot")) { const r = await pushHubspot(v); if (r.result === "done") n += r.contacts; } return `hubspot contacts: ${n}`; }, DUBLIN],
  ["revolut-pos", "40 4 * * *", async () => { let n = 0; for (const v of await venuesWith("revolut_pos")) { const r = await pullRevolutPos(v, 3); if (r.result === "done") n += r.days; } return `revolut pos days ${n}`; }],
  ["marketman", "10 5 * * *", async () => { let n = 0; for (const v of await venuesWith("marketman")) { const r = await pullMarketman(v); if (r.result === "done") n += r.updated + r.created; } return `marketman items ${n}`; }],
  ["marketing-rebalance", "15 6 * * 1", async () => { let n = 0; for (const { venueId } of await venuesWithMarketing()) { const v = await venueById(venueId); if ((await weeklyRebalance(v, null)).moved) n++; } return `marketing rebalanced ${n}`; }],
  ["snapfix", "*/30 * * * *", async () => { let n = 0; for (const v of await venuesWith("snapfix")) { const r = await pullSnapfix(v); if (r.result === "done") n += r.added + r.updated; } return `snapfix tasks ${n}`; }],
  [MONEY_CHECK, "45 7 * * *", moneyDaily, DUBLIN], // after overnight settlements land
  [INVOICES, "17 9 * * *", async () => { let n = 0; for (const v of await liveVenueList()) n += (await invoiceAutomation(v, appUrl())).made; return `repeating invoices: ${n}`; }, DUBLIN],
  [MEMBER_BONUS, "12 6 * * *", async () => `memberships: ${await grantMonthlyBonuses()} checked`, DUBLIN],
  [TOP_GAMES, "40 5 * * *", async () => `top games: ${await refreshTopGames()} listed`, DUBLIN],
  [PAYROLL, "20 6 * * *", payrollDaily, DUBLIN], // pay periods close at midnight
  [NUDGES, "5 10 * * *", onboardingNudges, DUBLIN],
  [BILLING, "10 7 1 * *", monthlyBilling, DUBLIN],
  [RETENTION, "50 3 * * *", retention, DUBLIN],
  ["reviews-sync", "33 8,14,20 * * *", async () => { let n = 0; for (const v of await venuesWith("google_business")) n += ((await syncGoogleReviews(v).catch(() => null)) as { added?: number } | null)?.added ?? 0; return `new reviews: ${n}`; }, DUBLIN],
];

export async function startJobs() {
  // Staff sign in as firstname.surname: give any account without a username one (idempotent).
  await ensureStaffUsernames().catch((e) => console.warn("usernames", e));
  const boss = new PgBoss({ connectionString: process.env.DATABASE_URL_DIRECT || process.env.DATABASE_URL, schema: "pgboss", max: Number(process.env.JOBS_POOL_MAX) || 3 });
  boss.on("error", (e) => console.error("jobs", e));
  await boss.start();
  // Older per-minute queues were folded into MINUTE: drop their stored schedules.
  for (const old of ["reconcile-payments", "email-retry", "control-scenes"]) await boss.unschedule(old).catch(() => {});
  for (const [name, cron, fn, opts] of SCHEDULE) {
    await boss.createQueue(name);
    await boss.schedule(name, cron, undefined, opts);
    await boss.work(name, tracked(name, fn));
  }
  if (process.env.SPORTS_FEED !== "off") await boss.send(TOP_GAMES, {}, { singletonKey: "boot", singletonSeconds: 3600 });
  return boss;
}

// If the database isn't reachable at boot (a deploy during a blip), keep retrying: payments,
// emails and syncs must never silently stay off until the next restart.
function boot(attempt = 1) {
  startJobs().catch((e) => {
    console.error(`jobs failed to start (attempt ${attempt}), retrying`, e instanceof Error ? e.message : e);
    setTimeout(() => boot(attempt + 1), Math.min(60_000, 2_000 * attempt));
  });
}
boot();
