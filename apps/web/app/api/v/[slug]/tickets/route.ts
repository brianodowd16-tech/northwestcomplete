import { buyTickets } from "@round/db/tickets";
import { venueBySlug } from "@round/db/services";
import { appUrl, currentGuest, errorJson, json, providerFor } from "@/lib/server";

/** { eventId, at (ISO start of the date), qty, idempotencyKey }: opens the venue's own checkout. */
export async function POST(req: Request, ctx: { params: Promise<{ slug: string }> }) {
  try {
    const guest = await currentGuest();
    if (!guest) return json({ error: "Sign in to buy tickets" }, 401);
    const venue = await venueBySlug((await ctx.params).slug);
    const b = (await req.json()) as Record<string, unknown>;
    const r = await buyTickets(venue, guest, { eventId: String(b.eventId ?? ""), occursAt: new Date(String(b.at ?? "")), qty: Number(b.qty), idempotencyKey: `${guest.id}:${String(b.idempotencyKey ?? "")}` }, await providerFor(venue), appUrl());
    return json({ orderId: r.orderId, checkout: r.checkout && { ...r.checkout, mode: process.env.REVOLUT_MODE === "prod" ? "prod" : "sandbox" } });
  } catch (e) {
    return errorJson(e);
  }
}
