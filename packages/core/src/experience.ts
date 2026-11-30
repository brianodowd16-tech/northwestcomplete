/**
 * Guest experience (the Revinate features a venue needs, plus complaint handling): feedback and NPS,
 * reviews from every site in one inbox, complaints from first word to resolution, guest segments and
 * email campaigns to guests who opted in.
 */
export class ExperienceError extends Error {}

// ---------------------------------------------------------------- feedback

/** Net Promoter Score from 0–10 answers: % promoters (9–10) minus % detractors (0–6). */
export function nps(scores: number[]) {
  const s = scores.filter((x) => Number.isInteger(x) && x >= 0 && x <= 10);
  if (!s.length) return null;
  return Math.round(((s.filter((x) => x >= 9).length - s.filter((x) => x <= 6).length) / s.length) * 100);
}

/**
 * Feedback is private and separate from the Google review prompt: every guest gets the same review
 * prompt whatever they rate (Google bans gating). A low rating only opens a complaint case for the team.
 */
export function checkFeedback(f: { rating: number; nps?: number | null; comment?: string }) {
  if (!Number.isInteger(f.rating) || f.rating < 1 || f.rating > 5) throw new ExperienceError("Tap a star rating");
  if (f.nps != null && (!Number.isInteger(f.nps) || f.nps < 0 || f.nps > 10)) throw new ExperienceError("Choose 0 to 10");
  return { opensCase: f.rating <= 2 };
}

// ---------------------------------------------------------------- reviews

export const REVIEW_SOURCES = { google: "Google", tripadvisor: "Tripadvisor", booking: "Booking.com", facebook: "Facebook", other: "Other" } as const;
export type ReviewSource = keyof typeof REVIEW_SOURCES;
const STARS: Record<string, number> = { ONE: 1, TWO: 2, THREE: 3, FOUR: 4, FIVE: 5 };

/** A Google Business Profile review (v4 API) in Complete's shape. Only the reviewer's display name is kept. */
export function fromGoogleReview(r: { reviewId?: string; name?: string; starRating?: string; comment?: string; createTime?: string; reviewer?: { displayName?: string }; reviewReply?: { comment?: string; updateTime?: string } }) {
  return {
    externalId: r.reviewId ?? r.name ?? "",
    rating: STARS[r.starRating ?? ""] ?? 0,
    text: (r.comment ?? "").slice(0, 4000),
    author: (r.reviewer?.displayName ?? "A Google user").slice(0, 80),
    postedAt: r.createTime ? new Date(r.createTime) : new Date(),
    reply: r.reviewReply?.comment ?? null,
    repliedAt: r.reviewReply?.updateTime ? new Date(r.reviewReply.updateTime) : null,
  };
}

export function reviewStats(reviews: { rating: number; reply: string | null; postedAt: Date }[], now = new Date()) {
  const rated = reviews.filter((r) => r.rating > 0);
  const recent = rated.filter((r) => now.getTime() - r.postedAt.getTime() < 30 * 86_400_000);
  const avg = (xs: { rating: number }[]) => (xs.length ? Math.round((xs.reduce((s, r) => s + r.rating, 0) / xs.length) * 10) / 10 : null);
  return {
    count: rated.length,
    average: avg(rated),
    last30: avg(recent),
    last30Count: recent.length,
    unanswered: reviews.filter((r) => !r.reply).length,
    byStars: [5, 4, 3, 2, 1].map((n) => ({ stars: n, count: rated.filter((r) => r.rating === n).length })),
  };
}

/** The instruction for an AI-drafted reply. The reviewer's name is never sent; a person edits and posts it. */
export function replyPrompt(venueName: string, review: { rating: number; text: string }) {
  return [
    `Draft a short reply (under 80 words) from the team at ${venueName}, an Irish hospitality venue, to this ${review.rating}-star review.`,
    `Warm, specific to what they said, no clichés, no exclamation-mark overload. Thank them by name only as "you".`,
    review.rating <= 3 ? `Acknowledge the problem without excuses, say what you're doing about it, and invite them to get in touch directly. Don't offer anything in return for changing the review.` : `Mention one thing they liked and invite them back.`,
    `Never mention alcohol promotions or offers. Reply only with the text.`,
    ``,
    `Review: """${review.text.slice(0, 2000)}"""`,
  ].join("\n");
}

// ---------------------------------------------------------------- complaints

export const COMPLAINT_CATEGORIES = { food: "Food", drink: "Drink", service: "Service", wait: "Waiting time", cleanliness: "Cleanliness", billing: "Billing", allergy: "Allergy", safety: "Safety or injury", room: "Room", noise: "Noise", other: "Other" } as const;
export type ComplaintCategory = keyof typeof COMPLAINT_CATEGORIES;
export const COMPLAINT_SOURCES = { in_person: "In person", phone: "Phone", email: "Email", feedback: "Feedback form", review: "Online review", social: "Social media" } as const;
export type ComplaintSource = keyof typeof COMPLAINT_SOURCES;
export const COMPLAINT_STATUS = { open: "New", in_progress: "Being handled", resolved: "Resolved" } as const;
export type ComplaintStatus = keyof typeof COMPLAINT_STATUS;
export const GESTURES = { none: "Nothing", apology: "Apology only", replacement: "Replaced the item", refund: "Refund", voucher: "Voucher for a future visit" } as const;
export type Gesture = keyof typeof GESTURES;

/** Allergy and safety complaints are always high priority: the manager is emailed straight away. */
export function complaintSeverity(category: ComplaintCategory, asked: "high" | "normal" = "normal") {
  return category === "allergy" || category === "safety" ? "high" : asked;
}

/** Closing a case needs what was done; refunds go through the order's refund (at the provider), not here. */
export function checkResolution(r: { resolution: string; gesture: Gesture; gestureCents: number }) {
  if (!r.resolution.trim()) throw new ExperienceError("Say how it was resolved");
  if (!(r.gesture in GESTURES)) throw new ExperienceError("Choose what was offered");
  if (r.gestureCents < 0 || r.gestureCents > 100_000) throw new ExperienceError("Check the amount");
  if ((r.gesture === "voucher" || r.gesture === "refund") && !r.gestureCents) throw new ExperienceError("Enter the amount");
}

/** First response within 24 hours; anything over that, or any open allergy/safety case, alerts the manager. */
export const RESPONSE_HOURS = 24;

// ---------------------------------------------------------------- segments and campaigns

export const SEGMENTS = {
  all: "Everyone who opted in",
  new: "New (joined in the last 30 days)",
  regulars: "Regulars (4+ visits in 90 days)",
  lapsed: "Lapsed (no visit for 60 days)",
  birthday: "Birthday this month",
} as const;
export type Segment = keyof typeof SEGMENTS;

export interface GuestFacts { joinedAt: Date; lastVisit: Date | null; visits90: number; dateOfBirth: string }

export function inSegment(g: GuestFacts, s: Segment, now = new Date()) {
  const days = (d: Date) => (now.getTime() - d.getTime()) / 86_400_000;
  switch (s) {
    case "all": return true;
    case "new": return days(g.joinedAt) <= 30;
    case "regulars": return g.visits90 >= 4;
    case "lapsed": return !!g.lastVisit && days(g.lastVisit) >= 60 && days(g.lastVisit) <= 365;
    case "birthday": return Number(g.dateOfBirth.slice(5, 7)) === now.getUTCMonth() + 1;
  }
}

/**
 * Words the Public Health (Alcohol) Act 2018 and the Code on alcohol marketing rule out of
 * promotions; campaigns with them aren't sent (food, events and rooms are fine).
 */
const DRINKS_PROMO = /\b(happy hour|2 ?for ?1|two for one|cheap (drinks|pints|shots)|free (drink|pint|shot|bottle|cocktail)s?|bottomless|unlimited (drinks|prosecco|wine)|half[- ]price (drinks|pints|wine|cocktails)|drinks? (offer|deal|promo)|€\d+ (pints|cocktails|shots))\b/i;

export function checkCampaign(c: { subject: string; body: string }) {
  if (!c.subject.trim() || !c.body.trim()) throw new ExperienceError("Add a subject and a message");
  if (c.subject.length > 120) throw new ExperienceError("Keep the subject under 120 characters");
  if (DRINKS_PROMO.test(`${c.subject} ${c.body}`)) throw new ExperienceError("Drinks price promotions can't be sent (Public Health (Alcohol) Act). Promote food, events or rooms instead.");
}

/** Merges {first_name} and adds the unsubscribe line every marketing email must carry. */
export function renderCampaign(c: { subject: string; body: string }, guest: { name: string }, venueName: string, unsubscribeUrl: string) {
  const first = guest.name.split(" ")[0] || "there";
  const merge = (s: string) => s.replace(/\{first_name\}/g, first);
  return { subject: merge(c.subject), text: `${merge(c.body)}\n\n${venueName}\n\nYou're getting this because you said yes to news from ${venueName}. Stop these emails: ${unsubscribeUrl}` };
}

// ---------------------------------------------------------------- Google Business Profile reviews (v4)

/** The latest reviews for a location ("accounts/{a}/locations/{l}"), newest first, up to 200. */
export async function listGoogleReviews(accessToken: string, location: string, fetchImpl: typeof fetch = fetch) {
  const out: ReturnType<typeof fromGoogleReview>[] = [];
  let pageToken = "";
  for (let i = 0; i < 4; i++) {
    const res = await fetchImpl(`https://mybusiness.googleapis.com/v4/${location}/reviews?pageSize=50&orderBy=updateTime%20desc${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ""}`, { headers: { Authorization: `Bearer ${accessToken}` } });
    const text = await res.text();
    if (!res.ok) throw new Error(`Google reviews failed: ${res.status} ${text.slice(0, 200)}`);
    const d = JSON.parse(text) as { reviews?: Parameters<typeof fromGoogleReview>[0][]; nextPageToken?: string };
    out.push(...(d.reviews ?? []).map(fromGoogleReview));
    if (!d.nextPageToken) break;
    pageToken = d.nextPageToken;
  }
  return out;
}

/** Posts (or replaces) the venue's public reply to a Google review. */
export async function replyGoogleReview(accessToken: string, location: string, reviewId: string, comment: string, fetchImpl: typeof fetch = fetch) {
  const res = await fetchImpl(`https://mybusiness.googleapis.com/v4/${location}/reviews/${encodeURIComponent(reviewId)}/reply`, { method: "PUT", headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" }, body: JSON.stringify({ comment: comment.slice(0, 4000) }) });
  if (!res.ok) throw new Error(`Google reply failed: ${res.status} ${(await res.text()).slice(0, 200)}`);
}
