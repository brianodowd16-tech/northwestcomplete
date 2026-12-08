import { isAdmin } from "@/lib/admin";
import { listLeads } from "@/lib/crm";

const cell = (v: unknown) => {
  const s = v == null ? "" : String(v);
  // Quote everything; neutralise spreadsheet formulas.
  return `"${(/^[=+\-@]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`;
};

export async function GET() {
  if (!(await isAdmin())) return new Response("Unauthorised", { status: 401 });
  const leads = await listLeads();
  const head = ["Name", "Email", "Phone", "Town", "Stage", "Score", "Priority", "Source", "Value (EUR)", "Next booking", "Consultation", "Message", "Created", "Last activity"];
  const rows = leads.map((l) => [l.name, l.email, l.phone, l.town, l.stage, l.score, l.priority, l.source, (l.valueCents / 100).toFixed(2), l.nextBooking ?? "", l.consultation, l.message, l.createdAt, l.lastActivity]);
  const csv = [head, ...rows].map((r) => r.map(cell).join(",")).join("\r\n");
  return new Response("﻿" + csv, {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="odowds-pipeline-${new Date().toISOString().slice(0, 10)}.csv"` },
  });
}
