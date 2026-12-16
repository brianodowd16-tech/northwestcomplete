import Link from "next/link";
import type { LegalDoc } from "@/lib/legal";
import { SUBPROCESSORS } from "@/lib/legal";

/** Renders one of Complete's legal documents (server component). */
export function LegalPage({ doc, subprocessors }: { doc: LegalDoc; subprocessors?: boolean }) {
  return (
    <div className="page stack" style={{ maxWidth: 760 }}>
      <Link href="/" className="label" style={{ textDecoration: "none" }}>Complete</Link>
      <h1 style={{ fontSize: 32, lineHeight: 1.1 }}>{doc.title}</h1>
      <p className="small muted" style={{ margin: 0 }}>Last updated {doc.updated} · <Link href="/terms">Terms</Link> · <Link href="/dpa">Data processing</Link> · <Link href="/privacy">Guest privacy</Link> · <Link href="/pricing">Pricing</Link></p>
      <p style={{ margin: 0 }}>{doc.intro}</p>
      {doc.sections.map((s) => (
        <section key={s.h} className="stack" style={{ gap: 6 }}>
          <h3>{s.h}</h3>
          <ul style={{ margin: 0, paddingLeft: 20 }}>{s.items.map((i) => <li key={i} style={{ marginBottom: 6 }}>{i}</li>)}</ul>
        </section>
      ))}
      {subprocessors ? (
        <section className="stack" style={{ gap: 6 }}>
          <h3>Sub-processors</h3>
          <div style={{ overflowX: "auto" }}>
            <table><thead><tr><th>Company</th><th>What for</th><th>Where</th></tr></thead>
              <tbody>{SUBPROCESSORS.map((p) => <tr key={p.name}><td>{p.name}</td><td>{p.what}</td><td>{p.where}</td></tr>)}</tbody></table>
          </div>
        </section>
      ) : null}
    </div>
  );
}
