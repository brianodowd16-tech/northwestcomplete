import { verifySession } from "@round/core";
import { cookies } from "next/headers";
import { LoginForm } from "@/components/LoginForm";
import { revolutIdConfig } from "@/lib/identity";
import { loadVenue, sessionSecret } from "@/lib/server";

export default async function LoginPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ next?: string; revolut?: string }> }) {
  const venue = await loadVenue((await params).slug);
  const sp = await searchParams;
  const next = sp.next;
  const rp = sp.revolut === "profile" ? verifySession((await cookies()).get("round_revolut_profile")?.value, "revolut_profile", sessionSecret()) : null;
  const prefill = rp ? (JSON.parse(rp) as { name: string | null; email: string | null }) : null;
  const notice = sp.revolut === "failed" ? "Revolut sign-in didn't complete. Try again, or use your mobile number." : sp.revolut === "nophone" ? "Revolut didn't share a verified mobile number. Use your mobile number instead." : null;
  // Only same-venue relative paths, so ?next can't redirect off-site.
  const safeNext = next && (next.startsWith(`/v/${venue.slug}`) || /^\/(me|g\/[A-Za-z0-9]+)(\/|$|\?)/.test(next)) && !next.startsWith("//") ? next : `/v/${venue.slug}`;
  return <LoginForm next={safeNext} venueName={venue.name} revolutStart={revolutIdConfig() ? `/api/auth/revolut/start?slug=${venue.slug}&next=${encodeURIComponent(safeNext)}` : null} prefill={prefill} notice={notice} />;
}
