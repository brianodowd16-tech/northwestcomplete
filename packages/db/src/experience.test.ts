import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as E from "./experience";
import { pool, systemDb } from "./index";
import * as K from "./knowhow";
import * as t from "./schema";
import { seed } from "./seed";
import * as svc from "./services";
import { resetDatabase } from "./setup";

process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? "postgres://round:round@localhost:5432/round_test";
let mj: svc.Venue, drum: svc.Venue, staff: svc.Staff, g: svc.Customer;

beforeAll(async () => {
  await seed(await resetDatabase());
  mj = await svc.venueBySlug("mj-oconnors");
  drum = await svc.venueBySlug("drumhierny");
  [staff] = await systemDb().select().from(t.staffUser).where(eq(t.staffUser.venueId, mj.id)).limit(1);
  g = await svc.createCustomer({ phone: "+353871118001", name: "Niamh Kelly", email: "niamh@x.ie", dateOfBirth: `1992-${String(new Date().getUTCMonth() + 1).padStart(2, "0")}-11`, marketingConsent: true });
  await svc.ensureMembership(mj, g.id);
});
afterAll(() => pool().end());

describe("know-how", () => {
  it("asks everyone to re-read an edited SOP and grades its quiz", async () => {
    const s = await K.saveSop(mj, { title: "Changing a keg", category: "bar", body: "1. Turn off gas…", quiz: "Gas first? | Yes | No" });
    const q = K.quizFor(s);
    const right = q[0].options.indexOf("Yes");
    expect((await K.readSop(mj, staff, s.id, [1 - right])).passed).toBe(false);
    expect((await K.readSop(mj, staff, s.id, [right])).passed).toBe(true);
    expect((await K.sops(mj, staff.id))[0]).toMatchObject({ read: true, readBy: 1 });
    await K.saveSop(mj, { id: s.id, title: "Changing a keg", category: "bar", body: "1. Turn off the gas at the cylinder…", quiz: "Gas first? | Yes | No" });
    expect(await K.sopsLeft(mj, staff.id)).toBe(1);
  });

  it("scores audits with critical items", async () => {
    await K.addStarterAudits(mj);
    const tpl = (await K.auditTemplates(mj)).find((x) => x.name === "Toilets")!;
    const all = tpl.items.map(() => "yes" as const);
    expect((await K.runAudit(mj, staff, tpl.id, all)).passed).toBe(true);
    const crit = tpl.items.findIndex((i) => i.critical);
    const r = await K.runAudit(mj, staff, tpl.id, all.map((a, i) => (i === crit ? "no" : a)), [], "Dryer broken");
    expect(r.passed).toBe(false);
    expect(r.failedItems[0].critical).toBe(true);
    expect((await K.auditHistory(mj)).trend.find((x) => x.name === "Toilets")!.count).toBe(2);
  });

  it("makes dynamic QR codes that count scans and can be repointed", async () => {
    const q = await K.createQr(mj, { purpose: "feedback", label: "Table tents" }, "https://complete.pub");
    expect(await K.scanQr(q.code)).toBe("https://complete.pub/v/mj-oconnors/feedback");
    await K.scanQr(q.code);
    await K.retargetQr(mj, q.id, { purpose: "link", link: "https://instagram.com/mjs" }, "https://complete.pub");
    expect(await K.scanQr(q.code)).toBe("https://instagram.com/mjs");
    expect((await K.qrCodes(mj))[0]).toMatchObject({ scans30: 3, scansAll: 3 });
    expect((await K.qrCodes(drum)).length).toBe(0);
    await K.archiveQr(mj, q.id);
    expect(await K.scanQr(q.code)).toBeNull();
  });
});

describe("guest experience", () => {
  it("turns low feedback and bad reviews into complaint cases, once", async () => {
    await E.leaveFeedback(mj, { rating: 5, nps: 10 });
    await E.leaveFeedback(mj, { rating: 2, nps: 3, comment: "Waited 40 minutes", contact: "087 000 0000" });
    expect(await E.upsertReviews(mj, "google", [{ externalId: "g1", rating: 1, text: "Cold chips", author: "Pat", postedAt: new Date() }, { externalId: "g2", rating: 5, text: "Brilliant", author: "Mary", postedAt: new Date() }])).toBe(2);
    expect(await E.upsertReviews(mj, "google", [{ externalId: "g1", rating: 1, text: "Cold chips", author: "Pat", postedAt: new Date(), reply: "Sorry Pat" }])).toBe(0);
    const open = await E.complaints(mj);
    expect(open.map((c) => c.c.source).sort()).toEqual(["feedback", "review"]);
    expect((await E.reviews(mj)).stats).toMatchObject({ count: 2, unanswered: 1 });
    expect((await E.feedbackSummary(mj)).nps).toBe(0);
  });

  it("handles a complaint to resolution, alerting on allergy cases", async () => {
    const c = await E.logComplaint(mj, staff, { source: "in_person", category: "allergy", summary: "Nut trace in dessert", guestName: "Table 4" });
    expect(c.severity).toBe("high");
    expect((await E.complaintHealth(mj)).map((a) => a.key)).toContain("complaints:high");
    await E.updateComplaint(mj, staff, c.id, { ownerId: "me" });
    await expect(E.updateComplaint(mj, staff, c.id, { status: "resolved", resolution: "", gesture: "none" })).rejects.toThrow();
    await E.updateComplaint(mj, staff, c.id, { status: "resolved", resolution: "Apologised, refunded dessert", gesture: "refund", gestureCents: 750, rootCause: "Allergen matrix out of date" });
    const s = await E.complaintStats(mj);
    expect(s.byRootCause[0][0]).toBe("Allergen matrix out of date");
    expect(s.avgHoursToRespond).not.toBeNull();
  });

  it("sends campaigns only to guests who opted in, once, and blocks drinks promotions", async () => {
    const counts = await E.segmentCounts(mj);
    expect(counts.all).toBeGreaterThanOrEqual(1);
    expect(counts.birthday).toBeGreaterThanOrEqual(1);
    await expect(E.saveCampaign(mj, staff, { name: "x", segment: "all", subject: "Happy hour", body: "x" })).rejects.toThrow(/Alcohol/);
    const c = await E.saveCampaign(mj, staff, { name: "Roast", segment: "birthday", subject: "Happy birthday {first_name}", body: "Dessert's on us" });
    const crm = await E.crmContacts(mj);
    expect(crm.find((x) => x.email === "niamh@x.ie")).toMatchObject({ name: "Niamh Kelly", venue: mj.name });
    expect((await E.guestCrmVenues(g.id)).venues.map((v) => v.id)).toContain(mj.id);
    const { recipients } = await E.claimCampaign(mj, c.id);
    expect(recipients.map((r) => r.email)).toContain("niamh@x.ie");
    await expect(E.claimCampaign(mj, c.id)).rejects.toThrow(/Already/);
    await E.unsubscribe(g.id);
    expect((await E.segmentCounts(mj)).all).toBe(counts.all - 1);
    expect((await E.crmContacts(mj)).some((x) => x.email === "niamh@x.ie")).toBe(false);
  });
});
