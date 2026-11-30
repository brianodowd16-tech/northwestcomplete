import { featureOn } from "@round/core";
import { staffTodo } from "@round/db/todo";
import Link from "next/link";
import { StaffNav } from "@/components/StaffNav";
import { VenueTheme } from "@/components/VenueTheme";
import { requireStaffFor } from "@/lib/server";

export const dynamic = "force-dynamic";

/** Everything that needs this person, from every part of Complete, in one list. */
export default async function Todo({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { staff, venue } = await requireStaffFor(slug);
  const items = await staffTodo(venue, staff);
  const quick: [string, string][] = [
    ...(featureOn(venue.features, "maintenance") ? ([["Report a problem", `/staff/${slug}/fix`]] as [string, string][]) : []),
    ...(featureOn(venue.features, "experience") ? ([["Log a complaint", `/staff/${slug}/knowhow`]] as [string, string][]) : []),
    ...(featureOn(venue.features, "stock") ? ([["Log waste", `/staff/${slug}/waste`]] as [string, string][]) : []),
  ];
  return (
    <div className="page stack" style={{ maxWidth: 640 }}>
      <VenueTheme color={venue.brandColor} />
      <div>
        <div className="label">{venue.name}</div>
        <StaffNav setup={venue.status === "setup"} slug={slug} current="todo" admin={staff.role === "admin"} />
        <h1 style={{ fontSize: 26 }}>{items.length ? "To do" : "All done"}</h1>
      </div>
      {items.length === 0 ? <div className="notice">Nothing needs you right now. 🎉</div> : (
        <div className="stack" style={{ gap: 8 }}>
          {items.map((i) => (
            <Link key={i.key} href={i.href} className="card row" style={{ textDecoration: "none", color: "inherit", borderLeft: `4px solid ${i.tone === "error" ? "var(--crit)" : i.tone === "warn" ? "#c77d0a" : "var(--line)"}` }}>
              <span>{i.text}</span><span className="muted">›</span>
            </Link>
          ))}
        </div>
      )}
      {quick.length > 0 && <div className="row wrap" style={{ gap: 8, justifyContent: "flex-start" }}>{quick.map(([l, h]) => <Link key={l} className="btn ghost sm" href={h}>{l}</Link>)}</div>}
    </div>
  );
}
