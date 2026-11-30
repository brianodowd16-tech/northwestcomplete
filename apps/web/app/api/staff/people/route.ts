import type { HireStage, LeaveKind, PostKind, RightToWork } from "@round/core";
import * as P from "@round/db/people";
import { createStaffToken } from "@round/db/platform";
import { Forbidden, venueById } from "@round/db/services";
import { sendEmail } from "@/lib/mail";
import { appUrl, currentStaff, errorJson, json } from "@/lib/server";

const euros = (v: string) => Math.round(Number(String(v).replace(",", ".")) * 100) || 0;

/** HR: everyone uses the noticeboard, leave and their contract; managers hire, issue contracts and decide leave. */
export async function POST(req: Request) {
  try {
    const staff = await currentStaff();
    if (!staff) return json({ error: "Sign in" }, 401);
    const venue = await venueById(staff.venueId);
    const b = (await req.json()) as Record<string, string>;
    const manager = () => { if (staff.role !== "admin") throw new Forbidden("Managers only"); };
    switch (b.action) {
      case "post":
        await P.addPost(venue, staff, { kind: b.kind as PostKind, title: b.title, body: b.body, toStaffId: b.toStaffId || null });
        return json({ message: b.kind === "shoutout" ? "Shout-out sent 🎉" : "Posted" });
      case "read":
        await P.markRead(venue, staff, b.id);
        return json({ message: "Thanks: marked as read" });
      case "post-delete":
        manager();
        await P.deletePost(venue, b.id);
        return json({ message: "Removed" });
      case "leave":
        await P.requestLeave(venue, staff, { kind: b.kind as LeaveKind, from: b.from, to: b.to || b.from, note: b.note });
        return json({ message: "Sent to your manager" });
      case "leave-cancel":
        await P.cancelLeave(venue, staff, b.id);
        return json({ message: "Cancelled" });
      case "leave-decide":
        manager();
        await P.decideLeave(venue, staff, b.id, b.approve === "1");
        return json({ message: b.approve === "1" ? "Approved: the days are blocked on the rota" : "Declined" });
      case "sign":
        await P.signContract(venue, staff, b.id, b.name);
        return json({ message: "Signed. A copy stays here for you." });
      case "emergency":
        await P.setEmergencyContact(venue, staff, b.contact);
        return json({ message: "Saved" });
      case "job-save":
        manager();
        await P.savePost(venue, { title: b.title ?? "", hours: b.hours, pay: b.pay, about: b.about });
        return json({ message: `Posted: share ${appUrl()}/jobs/${venue.slug}` });
      case "job-open":
        manager();
        await P.setPostOpen(venue, b.id, b.open === "1");
        return json({ message: b.open === "1" ? "Reopened" : "Closed" });
      case "stage":
        manager();
        await P.setStage(venue, b.id, b.stage as HireStage);
        return json({ message: "Moved" });
      case "hire": {
        manager();
        const added = await P.hire(venue, staff, b.id);
        const token = await createStaffToken(added.staffId, "invite");
        await sendEmail(added.email, `Welcome to ${venue.name}`, `Hi ${added.name.split(" ")[0]},\n\nWelcome to the team at ${venue.name}! Set your password here (the link works for 7 days):\n${appUrl()}/staff/reset?token=${token}\n\nThen sign in at ${appUrl()}/staff/login: your contract, handbook and training are waiting under Team.\n\nComplete · complete.pub`, staff.email).catch(() => false);
        return json({ message: `${added.name} hired and invited. Issue their contract below.` });
      }
      case "contract":
        manager();
        await P.issueContract(venue, staff, b.staffId, { employerAddress: b.address, jobTitle: b.jobTitle, startDate: b.startDate, endDate: b.endDate || null, hourlyRateCents: euros(b.rate), weeklyHours: Number(b.hours), probationMonths: Number(b.probation || 0) });
        return json({ message: "Contract issued: they sign it on their phone" });
      case "rtw":
        manager();
        await P.setRightToWork(venue, staff, b.staffId, b.rtw as RightToWork, b.expires || null);
        return json({ message: "Right to work recorded" });
    }
    return json({ error: "Unknown action" }, 400);
  } catch (e) {
    return errorJson(e);
  }
}
