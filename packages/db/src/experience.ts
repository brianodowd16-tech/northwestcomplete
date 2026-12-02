// Guest experience: private feedback and NPS, reviews in one inbox, complaint cases, segments and campaigns.
// Rules live in @round/core (experience.ts).
import { checkCampaign, checkFeedback, checkResolution, COMPLAINT_CATEGORIES, COMPLAINT_SOURCES, complaintSeverity, ExperienceError, inSegment, nps, RESPONSE_HOURS, REVIEW_SOURCES, reviewStats, SEGMENTS, type AlertSpec, type ComplaintCategory, type ComplaintSource, type ComplaintStatus, type Gesture, type ReviewSource, type Segment, localDate, type CrmContact } from "@round/core";
import { and, desc, eq, gte, inArray, isNull, ne, sql } from "drizzle-orm";
import { systemDb, withTenant } from "./index";
import * as t from "./schema";
import type { Staff, Venue } from "./services";

const clean = (v: unknown, n: number) => String(v ?? "").trim().slice(0, n);
type Tx = Parameters<Parameters<typeof withTenant>[1]>[0];

// ---------------------------------------------------------------- complaints

async function openCase(tx: Tx, venue: Venue, c: { source: ComplaintSource; category: ComplaintCategory; summary: string; detail?: string; guestName?: string; contact?: string; customerId?: string | null; orderId?: string | null; feedbackId?: string | null; reviewId?: string | null; loggedBy?: string | null; severity?: "high" | "normal" }) {
  const [row] = await tx
    .insert(t.complaint)
    .values({ tenantId: venue.tenantId, venueId: venue.id, source: c.source, category: c.category, severity: complaintSeverity(c.category, c.severity), summary: clean(c.summary, 160), detail: clean(c.detail, 4000), guestName: clean(c.guestName, 80), contact: clean(c.contact, 120), customerId: c.customerId ?? null, orderId: c.orderId ?? null, feedbackId: c.feedbackId ?? null, reviewId: c.reviewId ?? null, loggedBy: c.loggedBy ?? null })
    .onConflictDoNothing()
    .returning();
  return row ?? null;
}

/** A complaint logged by staff (in person, phone, email, social). */
export async function logComplaint(venue: Venue, staff: Staff, input: { source: ComplaintSource; category: ComplaintCategory; summary: string; detail?: string; guestName?: string; contact?: string; orderNumber?: number | null; high?: boolean }) {
  if (!(input.source in COMPLAINT_SOURCES)) throw new ExperienceError("Where did it come from?");
  if (!(input.category in COMPLAINT_CATEGORIES)) throw new ExperienceError("Choose what it's about");
  if (!clean(input.summary, 160)) throw new ExperienceError("Say what happened in a line");
  return withTenant(venue.tenantId, async (tx) => {
    let orderId: string | null = null, customerId: string | null = null;
    if (input.orderNumber) {
      const [o] = await tx.select().from(t.orders).where(and(eq(t.orders.venueId, venue.id), eq(t.orders.number, input.orderNumber)));
      if (!o) throw new ExperienceError(`No order #${input.orderNumber}`);
      orderId = o.id; customerId = o.customerId;
    }
    return (await openCase(tx, venue, { ...input, orderId, customerId, loggedBy: staff.id, severity: input.high ? "high" : "normal" }))!;
  });
}

/** Take it on, move it along, or close it with what was done (and the root cause, so it doesn't happen again). */
export async function updateComplaint(venue: Venue, staff: Staff, id: string, input: { status?: ComplaintStatus; ownerId?: string | null; resolution?: string; gesture?: Gesture; gestureCents?: number; rootCause?: string }) {
  return withTenant(venue.tenantId, async (tx) => {
    const [c] = await tx.select().from(t.complaint).where(and(eq(t.complaint.id, id), eq(t.complaint.venueId, venue.id)));
    if (!c) throw new ExperienceError("Not found");
    const set: Partial<typeof t.complaint.$inferInsert> = {};
    if (input.ownerId !== undefined) set.ownerId = input.ownerId === "me" ? staff.id : input.ownerId;
    if (input.status === "in_progress" || (input.ownerId && c.status === "open")) set.status = "in_progress";
    if (input.status === "resolved") {
      const r = { resolution: clean(input.resolution, 2000), gesture: input.gesture ?? "none", gestureCents: input.gestureCents ?? 0 };
      checkResolution(r);
      Object.assign(set, r, { status: "resolved", rootCause: clean(input.rootCause, 300), resolvedAt: new Date(), ownerId: c.ownerId ?? staff.id });
    }
    if (!c.firstResponseAt && Object.keys(set).length) set.firstResponseAt = new Date();
    const [row] = await tx.update(t.complaint).set(set).where(eq(t.complaint.id, c.id)).returning();
    return row;
  });
}

export async function complaints(venue: Venue, opts: { resolved?: boolean } = {}) {
  return withTenant(venue.tenantId, async (tx) => {
    const rows = await tx
      .select({ c: t.complaint, owner: t.staffUser.name, orderNumber: t.orders.number })
      .from(t.complaint)
      .leftJoin(t.staffUser, eq(t.staffUser.id, t.complaint.ownerId))
      .leftJoin(t.orders, eq(t.orders.id, t.complaint.orderId))
      .where(and(eq(t.complaint.venueId, venue.id), opts.resolved ? eq(t.complaint.status, "resolved") : ne(t.complaint.status, "resolved")))
      .orderBy(opts.resolved ? desc(t.complaint.resolvedAt) : sql`case ${t.complaint.severity} when 'high' then 0 else 1 end`, desc(t.complaint.createdAt))
      .limit(opts.resolved ? 50 : 200);
    return rows;
  });
}

/** 90 days of complaints by category and root cause, and how fast they were answered and closed. */
export async function complaintStats(venue: Venue, now = new Date()) {
  const since = new Date(now.getTime() - 90 * 86_400_000);
  const rows = await withTenant(venue.tenantId, (tx) => tx.select().from(t.complaint).where(and(eq(t.complaint.venueId, venue.id), gte(t.complaint.createdAt, since))));
  const hours = (a: Date | null, b: Date) => (a ? (a.getTime() - b.getTime()) / 3_600_000 : null);
  const avg = (xs: (number | null)[]) => { const v = xs.filter((x): x is number => x != null); return v.length ? Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 10) / 10 : null; };
  const by = <K extends string>(k: (c: (typeof rows)[number]) => K) => { const m = new Map<K, number>(); for (const c of rows) m.set(k(c), (m.get(k(c)) ?? 0) + 1); return [...m].sort((a, b) => b[1] - a[1]); };
  return { total: rows.length, open: rows.filter((c) => c.status !== "resolved").length, avgHoursToRespond: avg(rows.map((c) => hours(c.firstResponseAt, c.createdAt))), avgHoursToResolve: avg(rows.map((c) => hours(c.resolvedAt, c.createdAt))), byCategory: by((c) => c.category), byRootCause: by((c) => c.rootCause || "Not recorded").filter(([k]) => k !== "Not recorded") };
}

/** Alerts: complaints with no response after 24 hours, and any open allergy or safety case. */
export async function complaintHealth(venue: Venue, now = new Date()): Promise<AlertSpec[]> {
  const rows = await withTenant(venue.tenantId, (tx) => tx.select().from(t.complaint).where(and(eq(t.complaint.venueId, venue.id), ne(t.complaint.status, "resolved"))));
  const a: AlertSpec[] = [];
  const slow = rows.filter((c) => !c.firstResponseAt && now.getTime() - c.createdAt.getTime() > RESPONSE_HOURS * 3_600_000);
  if (slow.length) a.push({ key: "complaints:slow", severity: "warn", title: `${slow.length} complaint${slow.length > 1 ? "s" : ""} with no response after 24 hours`, detail: slow.map((c) => c.summary).slice(0, 3).join("; "), href: `/office/${venue.slug}/complaints` });
  const high = rows.filter((c) => c.severity === "high");
  if (high.length) a.push({ key: "complaints:high", severity: "error", title: `${high.length} open allergy or safety complaint${high.length > 1 ? "s" : ""}`, detail: high.map((c) => c.summary).slice(0, 3).join("; "), href: `/office/${venue.slug}/complaints` });
  return a;
}

// ---------------------------------------------------------------- feedback

/**
 * Private feedback after an order (signed-in guest) or from a QR code (anonymous). It never changes
 * the Google review prompt; a low rating opens a complaint case.
 */
export async function leaveFeedback(venue: Venue, input: { rating: number; nps?: number | null; comment?: string; orderId?: string | null; customerId?: string | null; contact?: string; name?: string }) {
  const { opensCase } = checkFeedback(input);
  return withTenant(venue.tenantId, async (tx) => {
    if (input.orderId) {
      const [o] = await tx.select().from(t.orders).where(and(eq(t.orders.id, input.orderId), eq(t.orders.venueId, venue.id), eq(t.orders.customerId, input.customerId ?? "")));
      if (!o) throw new ExperienceError("Order not found");
    }
    const [f] = await tx.insert(t.guestFeedback).values({ tenantId: venue.tenantId, venueId: venue.id, orderId: input.orderId ?? null, customerId: input.customerId ?? null, rating: input.rating, nps: input.nps ?? null, comment: clean(input.comment, 2000), contact: clean(input.contact, 120) }).onConflictDoNothing().returning();
    if (!f) throw new ExperienceError("Thanks: you've already told us about this order");
    if (opensCase) await openCase(tx, venue, { source: "feedback", category: "other", summary: `${input.rating}★ feedback${f.comment ? `: ${f.comment.slice(0, 120)}` : ""}`, detail: f.comment, guestName: clean(input.name, 80), contact: f.contact, customerId: f.customerId, orderId: f.orderId, feedbackId: f.id });
    return f;
  });
}

export async function feedbackFor(venue: Venue, orderId: string) {
  const [f] = await withTenant(venue.tenantId, (tx) => tx.select().from(t.guestFeedback).where(and(eq(t.guestFeedback.venueId, venue.id), eq(t.guestFeedback.orderId, orderId))));
  return f ?? null;
}

export async function feedbackSummary(venue: Venue, now = new Date()) {
  const since = new Date(now.getTime() - 90 * 86_400_000);
  const rows = await withTenant(venue.tenantId, (tx) => tx.select().from(t.guestFeedback).where(and(eq(t.guestFeedback.venueId, venue.id), gte(t.guestFeedback.createdAt, since))).orderBy(desc(t.guestFeedback.createdAt)));
  return { count: rows.length, average: rows.length ? Math.round((rows.reduce((s, r) => s + r.rating, 0) / rows.length) * 10) / 10 : null, nps: nps(rows.map((r) => r.nps).filter((x): x is number => x != null)), recent: rows.slice(0, 20) };
}

// ---------------------------------------------------------------- reviews

/** Saves reviews from a site (synced or typed in). New ones of 2 stars or fewer open a complaint case. */
export async function upsertReviews(venue: Venue, source: ReviewSource, list: { externalId: string; rating: number; text: string; author: string; postedAt: Date; reply?: string | null; repliedAt?: Date | null }[]) {
  if (!(source in REVIEW_SOURCES)) throw new ExperienceError("Choose the site");
  return withTenant(venue.tenantId, async (tx) => {
    let added = 0;
    for (const r of list) {
      if (!r.externalId || r.rating < 1 || r.rating > 5) continue;
      const [row] = await tx
        .insert(t.review)
        .values({ tenantId: venue.tenantId, venueId: venue.id, source, externalId: r.externalId.slice(0, 200), rating: r.rating, text: clean(r.text, 4000), author: clean(r.author, 80), postedAt: r.postedAt, reply: r.reply ?? null, repliedAt: r.repliedAt ?? null })
        .onConflictDoUpdate({ target: [t.review.venueId, t.review.source, t.review.externalId], set: { rating: r.rating, text: clean(r.text, 4000), reply: sql`coalesce(excluded.reply, ${t.review.reply})`, repliedAt: sql`coalesce(excluded.replied_at, ${t.review.repliedAt})` } })
        .returning({ id: t.review.id, created: sql<boolean>`(xmax = 0)` });
      if (row?.created) {
        added++;
        if (r.rating <= 2) await openCase(tx, venue, { source: "review", category: "other", summary: `${r.rating}★ ${REVIEW_SOURCES[source]} review${r.text ? `: ${r.text.slice(0, 120)}` : ""}`, detail: r.text, guestName: r.author, reviewId: row.id });
      }
    }
    return added;
  });
}

/** A review typed in from a site without an API (Tripadvisor, Booking.com). */
export async function addReview(venue: Venue, input: { source: ReviewSource; rating: number; text: string; author?: string; date?: string }) {
  const postedAt = /^\d{4}-\d{2}-\d{2}$/.test(input.date ?? "") ? new Date(`${input.date}T12:00:00Z`) : new Date();
  return upsertReviews(venue, input.source, [{ externalId: `manual:${Date.now()}`, rating: input.rating, text: input.text, author: input.author || "Guest", postedAt }]);
}

export async function reviewById(venue: Venue, id: string) {
  const [r] = await withTenant(venue.tenantId, (tx) => tx.select().from(t.review).where(and(eq(t.review.id, id), eq(t.review.venueId, venue.id))));
  if (!r) throw new ExperienceError("Not found");
  return r;
}

export async function saveReply(venue: Venue, staff: Staff, id: string, reply: string) {
  if (!clean(reply, 4000)) throw new ExperienceError("Write the reply");
  await withTenant(venue.tenantId, (tx) => tx.update(t.review).set({ reply: clean(reply, 4000), repliedAt: new Date(), replyBy: staff.id }).where(and(eq(t.review.id, id), eq(t.review.venueId, venue.id))));
}

export async function reviews(venue: Venue, now = new Date()) {
  const rows = await withTenant(venue.tenantId, (tx) => tx.select().from(t.review).where(eq(t.review.venueId, venue.id)).orderBy(desc(t.review.postedAt)).limit(200));
  return { rows, stats: reviewStats(rows, now) };
}

// ---------------------------------------------------------------- segments and campaigns

/** Guests at this venue who said yes to marketing, with what each segment needs. Deleted guests never appear. */
export async function optedIn(venue: Venue, now = new Date()) {
  const since90 = new Date(now.getTime() - 90 * 86_400_000);
  return withTenant(venue.tenantId, (tx) =>
    tx
      .select({
        id: t.customer.id, name: t.customer.name, email: t.customer.email, dateOfBirth: t.customer.dateOfBirth, joinedAt: t.membership.createdAt,
        lastVisit: sql<Date | null>`(select max(o.paid_at) from orders o where o.venue_id = ${venue.id} and o.customer_id = ${t.customer.id} and o.status = 'paid')`,
        visits90: sql<number>`(select count(*)::int from orders o where o.venue_id = ${venue.id} and o.customer_id = ${t.customer.id} and o.status = 'paid' and o.paid_at >= ${since90})`,
      })
      .from(t.membership)
      .innerJoin(t.customer, eq(t.customer.id, t.membership.customerId))
      .where(and(eq(t.membership.programmeId, venue.programmeId), eq(t.customer.marketingConsent, true), isNull(t.customer.deletedAt), ne(t.customer.email, ""))),
  );
}

export async function segmentCounts(venue: Venue, now = new Date()) {
  const gs = await optedIn(venue, now);
  return Object.fromEntries((Object.keys(SEGMENTS) as Segment[]).map((s) => [s, gs.filter((g) => inSegment({ ...g, joinedAt: g.joinedAt, lastVisit: g.lastVisit ? new Date(g.lastVisit) : null, dateOfBirth: String(g.dateOfBirth) }, s, now)).length])) as Record<Segment, number>;
}

export async function saveCampaign(venue: Venue, staff: Staff, input: { name: string; segment: Segment; subject: string; body: string }) {
  if (!(input.segment in SEGMENTS)) throw new ExperienceError("Choose who it goes to");
  checkCampaign(input);
  return withTenant(venue.tenantId, async (tx) => (await tx.insert(t.campaign).values({ tenantId: venue.tenantId, venueId: venue.id, name: clean(input.name, 80) || clean(input.subject, 80), segment: input.segment, subject: clean(input.subject, 120), body: clean(input.body, 8000), createdBy: staff.id }).returning())[0]);
}

/** Claims a draft for sending (once) and returns its recipients; the caller emails each and records the count. */
export async function claimCampaign(venue: Venue, id: string, now = new Date()) {
  const [c] = await withTenant(venue.tenantId, (tx) => tx.update(t.campaign).set({ status: "sent", sentAt: now }).where(and(eq(t.campaign.id, id), eq(t.campaign.venueId, venue.id), eq(t.campaign.status, "draft"))).returning());
  if (!c) throw new ExperienceError("Already sent");
  checkCampaign(c);
  const gs = (await optedIn(venue, now)).filter((g) => inSegment({ joinedAt: g.joinedAt, lastVisit: g.lastVisit ? new Date(g.lastVisit) : null, visits90: g.visits90, dateOfBirth: String(g.dateOfBirth) }, c.segment as Segment, now));
  return { campaign: c, recipients: gs.map((g) => ({ id: g.id, name: g.name, email: g.email })) };
}

export async function recordCampaignSent(venue: Venue, id: string, n: number) {
  await withTenant(venue.tenantId, (tx) => tx.update(t.campaign).set({ recipients: n }).where(and(eq(t.campaign.id, id), eq(t.campaign.venueId, venue.id))));
}

export async function campaigns(venue: Venue) {
  return withTenant(venue.tenantId, (tx) => tx.select().from(t.campaign).where(eq(t.campaign.venueId, venue.id)).orderBy(desc(t.campaign.createdAt)).limit(50));
}

/** One-click unsubscribe from an email: turns marketing consent off. */
export async function unsubscribe(customerId: string) {
  await systemDb().update(t.customer).set({ marketingConsent: false }).where(eq(t.customer.id, customerId));
}


/**
 * Who goes to the venue's CRM (HubSpot): guests who said yes to marketing, and wedding or event enquiries
 * made with consent. Nobody else, and nothing about what they drank or spent.
 */
export async function crmContacts(venue: Venue, now = new Date()): Promise<CrmContact[]> {
  const guests = (await optedIn(venue, now)).map((g) => ({ email: g.email, name: g.name, venue: venue.name, visits: g.visits90, lastVisit: g.lastVisit ? localDate(new Date(g.lastVisit), venue.timezone) : null }));
  const leads = await withTenant(venue.tenantId, (tx) => tx.select().from(t.sponsorLead).where(and(eq(t.sponsorLead.venueId, venue.id), ne(t.sponsorLead.email, ""))));
  return [...guests, ...leads.map((l) => ({ email: l.email, name: l.name, phone: l.phone || undefined, venue: venue.name, lead: [l.eventDate ? `event ${l.eventDate}` : "", l.guests ? `${l.guests} guests` : "", l.message].filter(Boolean).join(", ").slice(0, 300) || "event enquiry" }))];
}

/** The venues a guest belongs to, with their email, so they can be removed from each venue's CRM. */
export async function guestCrmVenues(customerId: string) {
  const [c] = await systemDb().select({ email: t.customer.email }).from(t.customer).where(eq(t.customer.id, customerId));
  if (!c?.email) return { email: "", venues: [] as Venue[] };
  const progs = await systemDb().select({ p: t.membership.programmeId }).from(t.membership).where(eq(t.membership.customerId, customerId));
  const venues = progs.length ? await systemDb().select().from(t.venue).where(inArray(t.venue.programmeId, progs.map((x) => x.p))) : [];
  return { email: c.email, venues };
}
