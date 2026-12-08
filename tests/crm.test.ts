import { beforeEach, describe, expect, it } from "vitest";
import { resetDbForTests } from "@/lib/db";
import {
  SlotUnavailable, busyBetween, completePastBookings, createBooking, dueReminders, getLead, listLeads,
  markReminded, pipelineStats, progressLead, rescheduleBooking, setBookingStatus, updateLead, upsertLead,
} from "@/lib/crm";

const NOW = new Date("2027-03-01T08:00:00Z");
const who = { name: "Mary Gallagher", email: "Mary@Example.ie", source: "booking" };

beforeEach(() => {
  process.env.PGLITE_DIR = "memory://";
  resetDbForTests();
});

describe("leads", () => {
  it("creates once per email and merges later details", async () => {
    const a = await upsertLead({ ...who, priority: "normal", project: "stove" });
    expect(a.created).toBe(true);
    expect(a.lead.email).toBe("mary@example.ie");
    const b = await upsertLead({ ...who, email: "mary@example.ie", phone: "0871234567", priority: "high" });
    expect(b.created).toBe(false);
    expect(b.lead.id).toBe(a.lead.id);
    expect(b.lead).toMatchObject({ phone: "0871234567", priority: "high", project: "stove" });
  });

  it("only moves forward automatically, but staff can move anywhere", async () => {
    const { lead } = await upsertLead(who);
    await progressLead(lead.id, "quoted", "test");
    await progressLead(lead.id, "booked", "test");
    expect((await getLead(lead.id))!.lead.stage).toBe("quoted");
    await updateLead(lead.id, { stage: "contacted", valueCents: 450000 });
    const after = (await getLead(lead.id))!;
    expect(after.lead).toMatchObject({ stage: "contacted", valueCents: 450000 });
    expect(after.events.map((e) => e.kind)).toContain("stage.changed");
  });
});

describe("bookings", () => {
  it("books, blocks overbooking, and moves the lead to booked", async () => {
    const { lead } = await upsertLead(who);
    const slot = "2027-03-02T10:00:00.000Z";
    const b1 = await createBooking(lead.id, { type: "survey", startsAt: "2027-03-03T10:00:00.000Z", name: who.name, email: who.email }, NOW);
    expect(b1.endsAt).toBe("2027-03-03T11:30:00.000Z");
    await expect(createBooking(lead.id, { type: "survey", startsAt: "2027-03-03T10:30:00.000Z", name: "X", email: "x@y.ie" }, NOW)).rejects.toBeInstanceOf(SlotUnavailable);

    // showroom has capacity 2: two concurrent bookings fit, the third doesn't
    const results = await Promise.allSettled([1, 2, 3].map((i) => createBooking(lead.id, { type: "showroom", startsAt: slot, name: `P${i}`, email: `p${i}@x.ie` }, NOW)));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(2);
    expect(results.filter((r) => r.status === "rejected")).toHaveLength(1);

    const full = await getLead(lead.id);
    expect(full!.lead.stage).toBe("booked");
    expect(full!.lead.score).toBeGreaterThanOrEqual(50);
    const hot = await upsertLead({ name: "Hot", email: "hot@x.ie", source: "consultation", priority: "high", project: "stove" });
    await createBooking(hot.lead.id, { type: "survey", startsAt: "2027-03-04T10:00:00.000Z", name: "Hot", email: "hot@x.ie", address: "Boyle" }, NOW);
    expect((await getLead(hot.lead.id))!.lead.score).toBe(100);
    expect(await busyBetween(new Date("2027-03-02T00:00:00Z"), new Date("2027-03-04T00:00:00Z"))).toHaveLength(3);
  });

  it("rejects times outside opening hours or too soon", async () => {
    const { lead } = await upsertLead(who);
    await expect(createBooking(lead.id, { type: "showroom", startsAt: "2027-03-02T19:00:00.000Z", ...who }, NOW)).rejects.toBeInstanceOf(SlotUnavailable);
    await expect(createBooking(lead.id, { type: "showroom", startsAt: "2027-03-01T09:30:00.000Z", ...who }, NOW)).rejects.toBeInstanceOf(SlotUnavailable);
    await expect(createBooking(lead.id, { type: "nope", startsAt: "2027-03-02T10:00:00.000Z", ...who }, NOW)).rejects.toBeInstanceOf(SlotUnavailable);
  });

  it("reschedules and cancels, freeing the slot", async () => {
    const { lead } = await upsertLead(who);
    const b = await createBooking(lead.id, { type: "video", startsAt: "2027-03-02T10:00:00.000Z", ...who }, NOW);
    const moved = await rescheduleBooking(b.id, "2027-03-02T14:00:00.000Z", "customer", NOW);
    expect(moved.startsAt).toBe("2027-03-02T14:00:00.000Z");
    await setBookingStatus(b.id, "cancelled");
    const other = await upsertLead({ ...who, email: "b@x.ie" });
    await expect(createBooking(other.lead.id, { type: "video", startsAt: "2027-03-02T14:00:00.000Z", name: "B", email: "b@x.ie" }, NOW)).resolves.toBeTruthy();
  });

  it("finds reminders and completes past visits", async () => {
    const { lead } = await upsertLead(who);
    const b = await createBooking(lead.id, { type: "showroom", startsAt: "2027-03-02T10:00:00.000Z", ...who }, NOW);
    const dayBefore = new Date("2027-03-01T12:00:00Z");
    expect((await dueReminders(dayBefore)).map((x) => x.id)).toEqual([b.id]);
    await markReminded(b.id);
    expect(await dueReminders(dayBefore)).toEqual([]);
    const done = await completePastBookings(new Date("2027-03-02T14:00:00Z"));
    expect(done.map((x) => x.id)).toEqual([b.id]);
    expect((await getLead(lead.id))!.lead.stage).toBe("visited");
  });

  it("reports pipeline stats and lists leads with next booking", async () => {
    const { lead } = await upsertLead(who);
    await createBooking(lead.id, { type: "showroom", startsAt: "2027-03-02T10:00:00.000Z", ...who }, NOW);
    await updateLead(lead.id, { valueCents: 300000 });
    const s = await pipelineStats(NOW);
    expect(s).toMatchObject({ upcoming: 1, next7d: 1, openValueCents: 300000 });
    const [row] = await listLeads();
    expect(row.nextBooking).toBe("2027-03-02T10:00:00.000Z");
  });
});
