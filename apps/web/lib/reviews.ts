import "server-only";
import { decryptSecret, googleToken, listGoogleReviews, replyGoogleReview } from "@round/core";
import { upsertReviews } from "@round/db/experience";
import { loadIntegration } from "@round/db/integrations";
import type { Venue } from "@round/db/services";
import { googleApp, secretsKey } from "./server";

/** The venue's connected Google Business Profile (the same connection Social uses), with a fresh token. */
async function google(venue: Venue) {
  const g = await loadIntegration(venue, "google_business"), app = googleApp(), key = secretsKey();
  if (!g?.secretEnc || !app || !key) return null;
  const { access_token } = await googleToken(app, { grant_type: "refresh_token", refresh_token: decryptSecret(g.secretEnc, key) });
  return { token: access_token, location: (g.config as Record<string, string>).location };
}

/** Pulls the latest Google reviews into the inbox. */
export async function syncGoogleReviews(venue: Venue) {
  const g = await google(venue);
  if (!g) return { result: "not_connected" as const };
  return { result: "done" as const, added: await upsertReviews(venue, "google", await listGoogleReviews(g.token, g.location)) };
}

/** Posts a reply on Google; false when Google isn't connected (the reply is still saved in Complete). */
export async function postGoogleReply(venue: Venue, reviewId: string, reply: string) {
  const g = await google(venue);
  if (!g) return false;
  await replyGoogleReview(g.token, g.location, reviewId, reply);
  return true;
}
