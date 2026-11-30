import { latestAgeCheck } from "@round/db/identity";
import Link from "next/link";
import { AgeCheck } from "@/components/AgeCheck";
import { ageCheckProvider } from "@/lib/identity";
import { currentGuest } from "@/lib/server";

export const dynamic = "force-dynamic";

/** Verify your age once, online, for every venue on Complete. Only the result is kept. */
export default async function AgeCheckPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const guest = await currentGuest();
  const n = (await searchParams).next;
  const next = n && n.startsWith("/") && !n.startsWith("//") ? n : "/me";
  if (!guest) return <div className="page stack" style={{ maxWidth: 560 }}><h1>Verify your age</h1><div className="notice">Open a venue and sign in first.</div><Link className="btn" href="/me">Your venues</Link></div>;
  const check = await latestAgeCheck(guest.id);
  const p = ageCheckProvider();
  const verified = !!guest.ageVerifiedAt;
  return (
    <div className="page stack" style={{ maxWidth: 560 }}>
      <Link href={next} className="label" style={{ textDecoration: "none" }}>‹ Back</Link>
      <h1 style={{ fontSize: 28 }}>Verify your age</h1>
      {verified ? (
        <div className="notice">✓ You&apos;re age-verified{guest.ageVerificationMethod === "online_check" ? " online" : ""}. No ID needed at the bar at any venue on Complete (staff may still ask).</div>
      ) : (
        <>
          <p className="muted">Once, in about two minutes: a photo of your passport, licence or age card and a quick selfie. Complete keeps only the result (18 or over: yes or no), never the photos or your document number. Or just show ID at the bar on your first drinks order.</p>
          {check?.status === "pending" && <div className="notice">Check in progress: the result shows here in a moment.</div>}
          {check?.status === "failed" && <div className="notice">That check didn&apos;t pass. Try again, or show ID at the bar.</div>}
          {p ? <AgeCheck next={next} test={p.name === "test"} pending={check?.status === "pending"} /> : <div className="notice">Online checks aren&apos;t available yet: show ID at the bar once.</div>}
        </>
      )}
    </div>
  );
}
