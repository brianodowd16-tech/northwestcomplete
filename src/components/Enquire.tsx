import Link from "next/link";

/** Closing band on range pages: send undecided visitors to the consultant. */
export function Enquire({ subject: _subject }: { subject: string }) {
  return (
    <div className="cta-band">
      <div>
        <h2>Not sure what&apos;s right for your home?</h2>
        <p>Tell us a little about your home and our specialists will point you to the right fire.</p>
      </div>
      <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
        <Link className="btn btn--primary" href="/#consultant">Begin your consultation</Link>
        <Link className="btn btn--outline-light" href="/shop">Available now</Link>
      </div>
    </div>
  );
}
