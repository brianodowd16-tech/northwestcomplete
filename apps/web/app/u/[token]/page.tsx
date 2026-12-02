import { verifySession } from "@round/core";
import { unsubscribe } from "@round/db/experience";
import { forgetInHubspot } from "@/lib/connect";
import { sessionSecret } from "@/lib/server";

export const dynamic = "force-dynamic";

/** One-click unsubscribe from a venue's emails (marketing consent off). */
export default async function Unsubscribe({ params }: { params: Promise<{ token: string }> }) {
  const id = verifySession(decodeURIComponent((await params).token), "unsub", sessionSecret());
  if (id) { await forgetInHubspot(id).catch(() => {}); await unsubscribe(id); }
  return (
    <div className="page stack" style={{ maxWidth: 480 }}>
      <h1>{id ? "You're unsubscribed" : "That link has expired"}</h1>
      <p className="muted">{id ? "You won't get news or offers by email any more. Order updates and receipts still come as normal. You can turn news back on in your account." : "Turn off emails in your account settings instead."}</p>
    </div>
  );
}
