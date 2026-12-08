import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetDbForTests } from "@/lib/db";
import { createBooking, getLead, upsertLead } from "@/lib/crm";
import { onBooked, onOrderPaid, runScheduledJobs } from "@/lib/automation";

const NOW = new Date("2027-03-01T08:00:00Z");
const sent: { to: string; subject: string; attachments?: { filename: string }[] }[] = [];

beforeEach(() => {
  process.env.PGLITE_DIR = "memory://";
  process.env.RESEND_API_KEY = "re_test";
  process.env.STAFF_EMAIL = "team@odowds.test";
  resetDbForTests();
  sent.length = 0;
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
    if (url === "https://api.resend.com/emails") sent.push(JSON.parse(String(init.body)) && { ...JSON.parse(String(init.body)), to: JSON.parse(String(init.body)).to[0] });
    return new Response("{}", { status: 200 });
  }));
});
afterEach(() => vi.unstubAllGlobals());

describe("automation", () => {
  it("confirms a booking to the customer with a calendar invite and alerts staff", async () => {
    const { lead } = await upsertLead({ name: "Mary Gallagher", email: "mary@example.ie", source: "booking" });
    const b = await createBooking(lead.id, { type: "showroom", startsAt: "2027-03-02T10:00:00.000Z", name: "Mary Gallagher", email: "mary@example.ie" }, NOW);
    await onBooked(b);
    const customer = sent.find((m) => m.to === "mary@example.ie")!;
    expect(customer.subject).toBe("Confirmed: Showroom visit, Tuesday, 2 March at 10:00");
    expect(customer.attachments?.[0].filename).toBe("odowds-appointment.ics");
    expect(sent.find((m) => m.to === "team@odowds.test")?.subject).toMatch(/^New booking: Showroom visit/);
    const events = (await getLead(lead.id))!.events.map((e) => e.kind);
    expect(events.filter((k) => k === "email.sent")).toHaveLength(2);
  });

  it("sends reminders once and follow-ups after the visit", async () => {
    const { lead } = await upsertLead({ name: "Seán Ó Briain", email: "sean@example.ie", source: "booking" });
    await createBooking(lead.id, { type: "video", startsAt: "2027-03-02T10:00:00.000Z", name: "Seán Ó Briain", email: "sean@example.ie" }, NOW);
    expect(await runScheduledJobs(new Date("2027-03-01T12:00:00Z"))).toEqual({ reminders: 1, completed: 0 });
    expect(await runScheduledJobs(new Date("2027-03-01T13:00:00Z"))).toEqual({ reminders: 0, completed: 0 });
    expect(await runScheduledJobs(new Date("2027-03-02T14:00:00Z"))).toEqual({ reminders: 0, completed: 1 });
    expect(sent.map((m) => m.subject)).toEqual(["Reminder: Video call on Tuesday at 10:00", "Thank you for visiting O'Dowd's"]);
    expect((await getLead(lead.id))!.lead.stage).toBe("visited");
  });

  it("marks a paying customer as won with the order value", async () => {
    await onOrderPaid({ id: 9, number: "9", total: "1250.00", billing: { first_name: "Aoife", last_name: "Byrne", email: "aoife@example.ie" } });
    const { findLeadByEmail } = await import("@/lib/crm");
    const lead = (await findLeadByEmail("aoife@example.ie"))!;
    expect(lead).toMatchObject({ stage: "won", valueCents: 125000, source: "online order" });
  });

  it("never lets an email failure break the flow", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("nope", { status: 500 })));
    const { lead } = await upsertLead({ name: "Pat Kelly", email: "pat@example.ie", source: "booking" });
    const b = await createBooking(lead.id, { type: "service", startsAt: "2027-03-02T10:00:00.000Z", name: "Pat Kelly", email: "pat@example.ie" }, NOW);
    await expect(onBooked(b)).resolves.toBeUndefined();
    expect((await getLead(lead.id))!.events.some((e) => e.kind === "automation.failed")).toBe(true);
  });
});
