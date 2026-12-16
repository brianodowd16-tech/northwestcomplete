import { featureOn, type Feature } from "@round/core";
import { venueBySlug } from "@round/db/services";
import Link from "next/link";
import { ClockButton } from "./ClockButton";

/** Which feature a page belongs to (pages not listed are always there). */
const PAGE_FEATURE: Record<string, Feature> = {
  books: "books", payroll: "payroll", stock: "stock", planner: "stock", waste: "stock", rota: "rota", shifts: "rota", timesheets: "rota", events: "events",
  social: "social", enquiries: "social", music: "songs", receipts: "spending", controls: "controls", devices: "controls", safety: "safety", compliance: "safety", board: "people", hr: "people", chat: "chat", functions: "functions", "functions-office": "functions", file: "people", rooms: "rooms", frontdesk: "rooms", "rooms-office": "rooms", spa: "rooms", "frontdesk-office": "rooms", "spa-office": "rooms", fix: "maintenance", maintenance: "maintenance", knowhow: "knowhow", sops: "knowhow", reviews: "experience", complaints: "experience", campaigns: "experience", marketing: "experience",
};

export async function StaffNav({ slug, current, admin, other, setup }: { slug: string; current: string; admin: boolean; other?: string; setup?: boolean }) {
  // The floor: six tabs. Bar, To do and Team open a short second row; everything else lives in one of those.
  const floorGroups: [string, string, [string, string, string][]][] = [
    ["till", "Till", [["till", "Till", `/staff/${slug}/till`], ["close", "Close day", `/staff/${slug}/close`]]],
    ["bar", "Bar", [["bar", "Bar", `/staff/${slug}/bar`], ["menu", "Sold out", `/staff/${slug}/menu`], ["music", "Music", `/staff/${slug}/music`], ["controls", "Controls", `/staff/${slug}/controls`]]],
    ["kitchen", "Kitchen", [["kitchen", "Kitchen", `/staff/${slug}/kitchen`]]],
    ["bookings", "Bookings", [["bookings", "Bookings", `/staff/${slug}/bookings`], ["floor", "Floor plan", `/staff/${slug}/floor`], ["frontdesk", "PMS", `/staff/${slug}/frontdesk`], ["spa", "Spa", `/staff/${slug}/spa`], ["functions", "Functions", `/staff/${slug}/functions`]]],
    ["todo", "To do", [["todo", "To do", `/staff/${slug}/todo`], ["safety", "Checks", `/staff/${slug}/safety`], ["rooms", "Rooms", `/staff/${slug}/rooms`], ["fix", "Fix", `/staff/${slug}/fix`], ["waste", "Waste", `/staff/${slug}/waste`], ["receipts", "Receipts", `/staff/${slug}/receipts`]]],
    ["team", "Team", [["chat", "Chat", `/staff/${slug}/chat`], ["board", "Noticeboard", `/staff/${slug}/board`], ["shifts", "My shifts", `/staff/${slug}/shifts`], ["file", "My file", `/staff/${slug}/file`], ["knowhow", "Know-how", `/staff/${slug}/knowhow`]]],
  ];
  // The back office in seven groups; the group you're in shows its pages as a second row.
  const groups: [string, string, [string, string, string][]][] = [
    ["home", "Today", [...(setup ? ([["setup", "Get started", `/office/${slug}/setup`]] as [string, string, string][]) : []), ["office", "Briefing", `/office/${slug}`], ["reports", "Reports", `/office/${slug}/reports`], ["group", "All venues", `/office/${slug}/group`]]],
    ["books", "Books", [["books", "Books", `/office/${slug}/books`], ["close-office", "Day close", `/office/${slug}/close`]]],
    ["menu", "Menu & stock", [["menuedit", "Menu", `/office/${slug}/menu`], ["stock", "Stock", `/office/${slug}/stock`], ["planner", "Planner", `/office/${slug}/planner`]]],
    ["people", "People", [["rota", "Rota", `/office/${slug}/rota`], ["timesheets", "Timesheets", `/office/${slug}/timesheets`], ["team", "Team", `/office/${slug}/team`], ["hr", "HR", `/office/${slug}/people`]]],
    ["ops", "Operations", [["frontdesk-office", "PMS", `/office/${slug}/frontdesk`], ["spa-office", "Spa", `/office/${slug}/spa`], ["rooms-office", "Rooms", `/office/${slug}/rooms`], ["functions-office", "Functions", `/office/${slug}/functions`], ["compliance", "Safety", `/office/${slug}/safety`], ["maintenance", "Maintenance", `/office/${slug}/maintenance`], ["sops", "SOPs and audits", `/office/${slug}/knowhow`]]],
    ["guests", "Guests", [["marketing", "Marketing hub", `/office/${slug}/marketing`], ["reviews", "Reviews", `/office/${slug}/reviews`], ["complaints", "Complaints", `/office/${slug}/complaints`], ["campaigns", "Campaigns", `/office/${slug}/campaigns`], ["social", "Social", `/office/${slug}/social`], ["events", "What's on", `/office/${slug}/events`], ["enquiries", "Enquiries", `/office/${slug}/enquiries`]]],
    ["setup", "Set-up", [["tables", "Tables", `/office/${slug}/tables`], ["qr", "QR codes", `/office/${slug}/qr`], ["devices", "Venue systems", `/office/${slug}/controls`], ["printers", "Printers", `/office/${slug}/printers`], ["integrations", "Integrations", `/office/${slug}/integrations`], ["payroll", "Payroll exports", `/office/${slug}/payroll`], ["settings", "Settings", `/office/${slug}/settings`]]],
  ];
  const office = groups.flatMap(([, , pages]) => pages);
  // Hide what this venue hasn't switched on (the page you're on always stays).
  const features = (await venueBySlug(slug).catch(() => null))?.features ?? null;
  const hotel = (await venueBySlug(slug).catch(() => null))?.kind === "hotel";
  const HOTEL_ONLY = new Set(["rooms", "frontdesk", "rooms-office", "spa", "frontdesk-office", "spa-office"]);
  const shown = ([k]: [string, string, string]) => k === current || ((!PAGE_FEATURE[k] || featureOn(features, PAGE_FEATURE[k])) && (hotel || !HOTEL_ONLY.has(k)));
  for (const list of [groups, floorGroups]) {
    for (const g of list) g[2] = g[2].filter(shown);
    for (let i = list.length - 1; i >= 0; i--) if (!list[i][2].length) list.splice(i, 1);
  }
  const inOffice = admin && office.some(([k]) => k === current);
  const all = inOffice ? groups : floorGroups;
  const group = all.find(([, , pages]) => pages.some(([k]) => k === current));
  const tabs: [string, string, string][] = all.map(([g, l, pages]) => [g, l, pages[0][2]]);
  const active = group?.[0] ?? current;
  const sub = group && group[2].length > 1 ? group[2] : null;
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
