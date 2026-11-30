import { featureOn, type Feature } from "@round/core";
import { venueBySlug } from "@round/db/services";
import Link from "next/link";
import { ClockButton } from "./ClockButton";

/** Which feature a page belongs to (pages not listed are always there). */
const PAGE_FEATURE: Record<string, Feature> = {
  books: "books", payroll: "payroll", stock: "stock", planner: "stock", waste: "stock", rota: "rota", shifts: "rota", timesheets: "rota", events: "events",
  social: "social", enquiries: "social", music: "songs", receipts: "spending", controls: "controls", devices: "controls", safety: "safety", compliance: "safety", board: "people", hr: "people", fix: "maintenance", maintenance: "maintenance", knowhow: "knowhow", sops: "knowhow", reviews: "experience", complaints: "experience", campaigns: "experience",
};

export async function StaffNav({ slug, current, admin, other, setup }: { slug: string; current: string; admin: boolean; other?: string; setup?: boolean }) {
  // Two short tab bars instead of one long one: the floor screens, and (for managers) the back office.
  const floor: [string, string, string][] = [
    ["till", "Till", `/staff/${slug}/till`],
    ["bar", "Bar", `/staff/${slug}/bar`],
    ["kitchen", "Kitchen", `/staff/${slug}/kitchen`],
    ["bookings", "Bookings", `/staff/${slug}/bookings`],
    ["menu", "Sold out", `/staff/${slug}/menu`],
    ["waste", "Waste", `/staff/${slug}/waste`],
    ["safety", "Food safety", `/staff/${slug}/safety`],
    ["fix", "Fix", `/staff/${slug}/fix`],
    ["knowhow", "Know-how", `/staff/${slug}/knowhow`],
    ["receipts", "Receipts", `/staff/${slug}/receipts`],
    ["music", "Music", `/staff/${slug}/music`],
    ["controls", "Controls", `/staff/${slug}/controls`],
    ["board", "Team", `/staff/${slug}/board`],
    ["shifts", "My shifts", `/staff/${slug}/shifts`],
  ];
  // The back office in seven groups; the group you're in shows its pages as a second row.
  const groups: [string, string, [string, string, string][]][] = [
    ["home", "Today", [...(setup ? ([["setup", "Get started", `/office/${slug}/setup`]] as [string, string, string][]) : []), ["office", "Briefing", `/office/${slug}`], ["reports", "Reports", `/office/${slug}/reports`]]],
    ["books", "Books", [["books", "Books", `/office/${slug}/books`]]],
    ["menu", "Menu & stock", [["menuedit", "Menu", `/office/${slug}/menu`], ["stock", "Stock", `/office/${slug}/stock`], ["planner", "Planner", `/office/${slug}/planner`]]],
    ["premises", "Premises", [["maintenance", "Maintenance", `/office/${slug}/maintenance`], ["sops", "SOPs and audits", `/office/${slug}/knowhow`]]],
    ["people", "People", [["rota", "Rota", `/office/${slug}/rota`], ["timesheets", "Timesheets", `/office/${slug}/timesheets`], ["team", "Team", `/office/${slug}/team`], ["hr", "HR", `/office/${slug}/people`], ["compliance", "Food safety & training", `/office/${slug}/safety`]]],
    ["guests", "Guests", [["reviews", "Reviews", `/office/${slug}/reviews`], ["complaints", "Complaints", `/office/${slug}/complaints`], ["campaigns", "Campaigns", `/office/${slug}/campaigns`], ["events", "What's on", `/office/${slug}/events`], ["social", "Social", `/office/${slug}/social`], ["enquiries", "Enquiries", `/office/${slug}/enquiries`]]],
    ["setup", "Set-up", [["tables", "Tables", `/office/${slug}/tables`], ["qr", "QR codes", `/office/${slug}/qr`], ["devices", "Venue systems", `/office/${slug}/controls`], ["integrations", "Integrations", `/office/${slug}/integrations`], ["payroll", "Payroll exports", `/office/${slug}/payroll`], ["settings", "Settings", `/office/${slug}/settings`]]],
  ];
  const office = groups.flatMap(([, , pages]) => pages);
  const group = groups.find(([, , pages]) => pages.some(([k]) => k === current));
  // Hide what this venue hasn't switched on (the page you're on always stays).
  const features = (await venueBySlug(slug).catch(() => null))?.features ?? null;
  const shown = ([k]: [string, string, string]) => k === current || !PAGE_FEATURE[k] || featureOn(features, PAGE_FEATURE[k]);
  for (const g of groups) g[2] = g[2].filter(shown);
  for (let i = groups.length - 1; i >= 0; i--) if (!groups[i][2].length) groups.splice(i, 1);
  floor.splice(0, floor.length, ...floor.filter(shown));
  const inOffice = admin && office.some(([k]) => k === current);
  const tabs: [string, string, string][] = inOffice ? groups.map(([g, l, pages]) => [g, l, pages[0][2]]) : floor;
  const active = inOffice ? group?.[0] : current;
  const sub = inOffice && group && group[2].length > 1 ? group[2] : null;
  return (
    <>
      {other && <div className="notice" style={{ marginBottom: 10 }}>You&apos;re signed in for this venue, not {other}. Sign out to switch venue.</div>}
      {setup && admin && current !== "setup" && (
        <div className="notice" style={{ marginBottom: 10 }}>
          Test mode: guests can try ordering, but no real payments are taken. <Link href={`/office/${slug}/setup`}>Finish setting up</Link>
        </div>
      )}
      <div className="row" style={{ borderBottom: "1px solid var(--line)", marginBottom: 18, alignItems: "flex-end", flexWrap: "wrap-reverse", rowGap: 6 }}>
        <nav className="tabs" aria-label={inOffice ? "Back office" : "Staff"} style={{ border: 0, margin: 0, flex: "1 1 300px", minWidth: 0, flexWrap: "wrap" }}>
          {tabs.map(([k, l, href]) => (
            <Link key={k} href={href} aria-current={active === k ? "page" : undefined}>
              {l}
            </Link>
          ))}
        </nav>
        <div className="row" style={{ paddingBottom: 8, gap: 6, marginLeft: "auto", whiteSpace: "nowrap" }}>
          {admin && <Link className="btn ghost sm" href={inOffice ? `/staff/${slug}/till` : `/office/${slug}`}>{inOffice ? "Floor screens" : "Back office"}</Link>}
          <Link className="btn ghost sm" href="/staff/security" aria-current={current === "account" ? "page" : undefined}>Account</Link>
          <ClockButton />
          <form action="/api/auth/logout?to=/staff/login" method="post">
            <button className="btn ghost sm">Sign out</button>
          </form>
        </div>
      </div>
      {sub && (
        <nav className="row wrap" aria-label="Section" style={{ justifyContent: "flex-start", gap: 6, marginTop: -8, marginBottom: 16 }}>
          {sub.map(([k, l, href]) => <Link key={k} href={href} className={`btn sm ${current === k ? "" : "ghost"}`}>{l}</Link>)}
        </nav>
      )}
    </>
  );
}
