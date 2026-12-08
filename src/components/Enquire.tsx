import Link from "next/link";
import { STORE } from "@/lib/config";

export function Enquire({ subject }: { subject: string }) {
  return (
    <div className="cta-band">
      <div>
        <h2>Looking for {subject}?</h2>
        <p>See what's in stock to buy online today, or email the team about any model in the range.</p>
      </div>
      <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
        <Link className="btn btn--primary" href="/shop">Shop offers</Link>
        <a className="btn btn--outline-light" href={`mailto:${STORE.email}?subject=${encodeURIComponent(`Enquiry: ${subject}`)}`}>Email the team</a>
      </div>
    </div>
  );
}
