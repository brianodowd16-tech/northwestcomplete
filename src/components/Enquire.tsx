import Link from "next/link";
import { STORE } from "@/lib/config";

export function Enquire({ subject }: { subject: string }) {
  return (
    <div className="cta-band">
      <div>
        <h2>Interested in {subject}?</h2>
        <p>Prices depend on model, finish and installation. Book a free showroom visit or home survey and we'll specify the right option for your home.</p>
      </div>
      <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
        <Link className="btn btn--primary" href="/book">Book a showroom visit</Link>
        <a className="btn btn--outline-light" href={`mailto:${STORE.email}?subject=${encodeURIComponent(`Enquiry: ${subject}`)}`}>Email the team</a>
      </div>
    </div>
  );
}
