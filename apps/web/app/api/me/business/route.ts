import { businessesFor } from "@round/db/spending";
import { currentGuest, json } from "@/lib/server";

/** The businesses this guest buys for (for the checkout's "Business purchase" option). */
export async function GET() {
  const guest = await currentGuest();
  if (!guest) return json({ businesses: [] });
  return json({ businesses: await businessesFor(guest.id) });
}
