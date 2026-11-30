import { googleReviewUrl } from "@round/core";
import { venueBySlug } from "@round/db/services";

/** For review QR codes: Google's review page, the same for everyone, nothing given in return. */
export async function GET(req: Request, ctx: { params: Promise<{ slug: string }> }) {
  const slug = (await ctx.params).slug;
  const venue = await venueBySlug(slug).catch(() => null);
  if (!venue?.googlePlaceId) return Response.redirect(new URL(`/v/${slug}`, req.url), 302);
  return Response.redirect(googleReviewUrl(venue.googlePlaceId), 302);
}
