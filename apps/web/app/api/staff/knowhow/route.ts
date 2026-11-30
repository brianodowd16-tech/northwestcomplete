import { featureOn, type AuditAnswer, type ComplaintCategory, type ComplaintSource, type QrPurpose } from "@round/core";
import { logComplaint } from "@round/db/experience";
import * as K from "@round/db/knowhow";
import { reportTask } from "@round/db/maintenance";
import { managerEmails } from "@round/db/platform";
import { Forbidden, venueById } from "@round/db/services";
import { sendEmail } from "@/lib/mail";
import { appUrl, currentStaff, errorJson, json } from "@/lib/server";

/** SOPs, audits and complaints logged on the floor (any staff); writing SOPs, audit forms and QR codes (managers). */
export async function POST(req: Request) {
  try {
    const staff = await currentStaff();
    if (!staff) return json({ error: "Sign in" }, 401);
    const venue = await venueById(staff.venueId);
    const b = (await req.json()) as Record<string, unknown>;
    const s = (k: string) => String(b[k] ?? "");
    const manager = () => { if (staff.role !== "admin") throw new Forbidden("Managers only"); };
    switch (b.action) {
      case "sop-read": {
        const g = await K.readSop(venue, staff, s("id"), Array.isArray(b.answers) ? (b.answers as number[]) : []);
        return g.passed ? json({ message: g.score < 100 ? `Passed (${g.score}%)` : "Marked as read", ...g }) : json({ error: `${g.score}%: have another read and try again`, ...g }, 400);
      }
      case "sop-save":
        manager();
        await K.saveSop(venue, { id: s("id") || undefined, title: s("title"), category: s("category"), body: s("body"), quiz: s("quiz"), mustRead: b.mustRead === "on" || b.mustRead === true });
        return json({ message: s("id") ? "Updated: everyone is asked to read it again" : "Saved: the team will see it under Know-how" });
      case "sop-archive":
        manager();
        await K.archiveSop(venue, s("id"));
        return json({ message: "Archived" });
      case "audit-template":
        manager();
        await K.saveAuditTemplate(venue, s("name"), s("items"));
        return json({ message: "Audit form saved" });
      case "audit-starter":
        manager();
        await K.addStarterAudits(venue);
        return json({ message: "Starter forms added: bar, toilets, bedroom, mystery guest" });
      case "audit-archive":
        manager();
        await K.archiveAuditTemplate(venue, s("id"));
        return json({ message: "Removed" });
      case "audit-run": {
        const r = await K.runAudit(venue, staff, s("templateId"), (b.answers as AuditAnswer[]) ?? [], (b.notes as string[]) ?? [], s("summary"));
        // Failed items become repair tasks when Maintenance is on; critical failures email the managers.
        if (featureOn(venue.features, "maintenance")) for (const f of r.failedItems) await reportTask(venue, { staff }, { title: `${r.templateName}: ${f.text}`.slice(0, 120), note: f.note, priority: f.critical ? "urgent" : "normal" });
        if (r.criticalFailed.length) for (const to of await managerEmails(venue)) await sendEmail(to, `Critical item failed: ${r.templateName}`, `${staff.name} ran "${r.templateName}" at ${venue.name}: ${r.score}%.\n\nFailed: ${r.failedItems.filter((f) => f.critical).map((f) => f.text).join(", ")}\n\n${appUrl()}/office/${venue.slug}/knowhow`, undefined, undefined, `audit:${r.run.id}:${to}`).catch(() => false);
        return json({ message: `${r.score}%: ${r.passed ? "passed" : "not passed"}${r.failedItems.length && featureOn(venue.features, "maintenance") ? `. ${r.failedItems.length} item${r.failedItems.length > 1 ? "s" : ""} added to Fix` : ""}` });
      }
      case "complaint": {
        const c = await logComplaint(venue, staff, { source: s("source") as ComplaintSource, category: s("category") as ComplaintCategory, summary: s("summary"), detail: s("detail"), guestName: s("guestName"), contact: s("contact"), orderNumber: Number(s("orderNumber")) || null, high: b.high === "on" });
        if (c.severity === "high") for (const to of await managerEmails(venue)) await sendEmail(to, `Urgent complaint: ${c.summary}`, `${staff.name} logged a ${c.category} complaint at ${venue.name}:\n\n${c.summary}\n${c.detail}\n\n${appUrl()}/office/${venue.slug}/complaints`, undefined, undefined, `complaint:${c.id}:${to}`).catch(() => false);
        return json({ message: c.severity === "high" ? "Logged as urgent: the manager has been emailed" : "Logged" });
      }
      case "qr-create":
        manager();
        await K.createQr(venue, { purpose: s("purpose") as QrPurpose, label: s("label"), link: s("link"), colour: s("colour") }, appUrl());
        return json({ message: "QR code ready: print it below" });
      case "qr-retarget":
        manager();
        await K.retargetQr(venue, s("id"), { purpose: s("purpose") as QrPurpose, link: s("link") }, appUrl());
        return json({ message: "Updated: printed codes now go to the new place" });
      case "qr-archive":
        manager();
        await K.archiveQr(venue, s("id"));
        return json({ message: "Turned off" });
    }
    return json({ error: "Unknown action" }, 400);
  } catch (e) {
    return errorJson(e);
  }
}
