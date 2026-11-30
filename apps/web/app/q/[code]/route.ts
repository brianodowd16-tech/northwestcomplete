import { scanQr } from "@round/db/knowhow";

/** A printed QR code: counts the scan (per day, nothing personal) and sends the phone on. */
export async function GET(req: Request, ctx: { params: Promise<{ code: string }> }) {
  const target = await scanQr((await ctx.params).code).catch(() => null);
  return Response.redirect(target ?? new URL("/", req.url).toString(), 302);
}
