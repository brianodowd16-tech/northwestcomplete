import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addTeamMember } from "./admin";
import { pool, systemDb } from "./index";
import { pruneData } from "./platform";
import * as R from "./rooms";
import * as t from "./schema";
import { seed } from "./seed";
import * as svc from "./services";
import { resetDatabase } from "./setup";
import { staffTodo } from "./todo";

process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? "postgres://round:round@localhost:5432/round_test";
let drum: svc.Venue, mj: svc.Venue, boss: svc.Staff, ana: svc.Staff, ben: svc.Staff;
const staff = async (id: string) => (await systemDb().select().from(t.staffUser).where(eq(t.staffUser.id, id)))[0];
const d = (n: number) => { const x = new Date(); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };

beforeAll(async () => {
  await seed(await resetDatabase());
  drum = await svc.venueBySlug("drumhierny");
  mj = await svc.venueBySlug("mj-oconnors");
  [boss] = await systemDb().select().from(t.staffUser).where(eq(t.staffUser.venueId, drum.id)).limit(1);
  ana = await staff((await addTeamMember(drum, boss, { name: "Ana Kowalska", email: "ana@drum.ie", role: "staff" })).staffId);
  ben = await staff((await addTeamMember(drum, boss, { name: "Ben Ryan", email: "ben@drum.ie", role: "staff" })).staffId);
});
afterAll(() => pool().end());

describe("front desk and housekeeping", () => {
  let oak: { id: string }, ash: { id: string }, elm: { id: string };
  it("books rooms without double-booking and checks guests in and out", async () => {
    oak = await R.saveRoom(drum, boss, { name: "Oak Treehouse", area: "Woods", credits: 12 });
    ash = await R.saveRoom(drum, boss, { name: "Ash Treehouse", area: "Woods" });
    elm = await R.saveRoom(drum, boss, { name: "Elm Cabin", area: "Lake" });
    await expect(R.saveRoom(drum, ana, { name: "x" })).rejects.toThrow(/Managers/);
    const s1 = await R.addStay(drum, boss, { roomId: oak.id, guestName: "Murphy", arrival: d(-2), departure: d(0) });
    await expect(R.addStay(drum, boss, { roomId: oak.id, guestName: "Clash", arrival: d(-1), departure: d(1) })).rejects.toThrow(/already booked/);
    await R.addStay(drum, boss, { roomId: oak.id, guestName: "Kelly", arrival: d(0), departure: d(2) }); // same-day turnaround is fine
    const s3 = await R.addStay(drum, boss, { roomId: elm.id, guestName: "Byrne", arrival: d(-1), departure: d(3) });
    await R.checkIn(drum, boss, s1.id);
    expect((await R.checkIn(drum, boss, s3.id)).warning).toBeNull(); // rooms start inspected
    const fd = await R.frontDesk(drum);
    expect(fd.departures.map((x) => x.s.guestName)).toEqual(["Murphy"]);
    expect(fd.arrivals.map((x) => x.s.guestName)).toEqual(["Kelly"]);
    await R.checkOut(drum, boss, s1.id);
    const b = await R.board(drum);
    expect(b.find((r) => r.name === "Oak Treehouse")).toMatchObject({ hkStatus: "dirty", occupied: false, need: { kind: "departure", priority: 0 } });
    expect(b.find((r) => r.name === "Elm Cabin")!.need).toBeNull(); // in house, room still inspected
    expect(b.find((r) => r.name === "Ash Treehouse")!.need).toBeNull();
  });

  it("plans the day, runs a room through cleaning and inspection, and keeps it fair", async () => {
    await systemDb().update(t.room).set({ hkStatus: "dirty" }).where(eq(t.room.id, ash.id));
    await expect(R.planDay(drum, boss, [])).rejects.toThrow(/Nobody/);
    const plan = await R.planDay(drum, boss, [ana.id, ben.id]);
    expect(plan.created).toBe(2);
    expect(await R.planDay(drum, boss, [ana.id, ben.id])).toEqual({ created: 0 }); // idempotent
    const anaRooms = await R.myRooms(drum, ana), benRooms = await R.myRooms(drum, ben);
    expect(anaRooms.length + benRooms.length).toBe(2);
    expect(Math.min(anaRooms.length, benRooms.length)).toBe(1);
    const mine = [...anaRooms, ...benRooms].find((r) => r.name === "Oak Treehouse")!;
    const who = mine.task!.assignedTo === ana.id ? ana : ben, other = who === ana ? ben : ana;
    expect((await staffTodo(drum, who)).map((i) => i.key)).toContain("rooms");
    await expect(R.taskAction(drum, other, mine.task!.id, "start")).rejects.toThrow(/someone else/);
    await R.taskAction(drum, who, mine.task!.id, "start");
    await R.taskAction(drum, who, mine.task!.id, "finish");
    await expect(R.taskAction(drum, who, mine.task!.id, "pass")).rejects.toThrow(/supervisor/);
    await expect(R.taskAction(drum, boss, mine.task!.id, "fail")).rejects.toThrow(/redoing/);
    expect((await R.taskAction(drum, boss, mine.task!.id, "fail", "Bathroom mirror smeared")).status).toBe("dirty");
    await R.taskAction(drum, who, mine.task!.id, "start");
    await R.taskAction(drum, who, mine.task!.id, "finish");
    expect((await R.taskAction(drum, boss, mine.task!.id, "pass")).status).toBe("inspected");
  });

  it("handles guest requests, out of order, lost property and name retention", async () => {
    await R.addRequest(drum, boss, { roomId: elm.id, type: "towels", note: "2 bath towels" });
    expect((await staffTodo(drum, ana)).map((i) => i.key)).toContain("requests");
    const [req] = await R.openRequests(drum);
    await R.completeRequest(drum, ana, req.id);
    expect(await R.openRequests(drum)).toEqual([]);
    await expect(R.setOutOfOrder(drum, boss, ash.id, true)).rejects.toThrow(/why/);
    await R.setOutOfOrder(drum, boss, ash.id, true, "Leak under the sink");
    expect((await R.board(drum)).find((r) => r.name === "Ash Treehouse")!.need).toBeNull();
    const item = await R.addLost(drum, ana, { description: "Blue scarf", roomId: oak.id });
    await expect(R.closeLost(drum, boss, item.id, "returned", "")).rejects.toThrow(/Who/);
    await R.closeLost(drum, boss, item.id, "returned", "Posted to Ms Murphy, An Post tracked");
    const old = await R.addStay(drum, boss, { roomId: ash.id, guestName: "Old Guest", arrival: "2025-01-01", departure: "2025-01-03" });
    await pruneData();
    expect((await systemDb().select().from(t.stay).where(eq(t.stay.id, old.id)))[0].guestName).toBe("");
  });

  it("shows the live floor plan for tables", async () => {
    const plan = await R.floorPlan(mj);
    expect(plan.tables.length).toBeGreaterThan(0);
    expect(plan.tables.every((x) => x.state === "free")).toBe(true);
    expect(plan.bookingsSoon).toMatchObject({ n: expect.any(Number) });
  });
});

describe("Mews bookings sync", () => {
  it("adds, updates and moves stays idempotently and drives occupancy from Mews", async () => {
    const birch = await R.saveRoom(drum, boss, { name: "Birch Lodge", area: "Lake" });
    const p = { externalId: "mews-1", room: "birch lodge", guestName: "M. Murphy", arrival: d(0), departure: d(2), adults: 2, status: "booked" as const };
    const first = await R.syncStays(drum, "mews", [p, { ...p, externalId: "mews-2", room: "Nowhere 9" }, { ...p, externalId: "mews-3", status: "cancelled" }]);
    expect(first).toEqual({ added: 1, updated: 0, unknownRooms: ["Nowhere 9"] });
    expect(await R.syncStays(drum, "mews", [p])).toEqual({ added: 0, updated: 0, unknownRooms: [] }); // nothing changed
    const [s] = await systemDb().select().from(t.stay).where(eq(t.stay.externalId, "mews-1"));
    expect(s).toMatchObject({ source: "mews", status: "booked", roomId: birch.id });
    await expect(R.checkIn(drum, boss, s.id)).rejects.toThrow(/Mews/); // the desk uses Mews for these
    expect((await R.frontDesk(drum)).arrivals.some((x) => x.s.id === s.id)).toBe(true);

    await R.syncStays(drum, "mews", [{ ...p, status: "in_house" }]);
    expect((await systemDb().select().from(t.room).where(eq(t.room.id, birch.id)))[0].occupied).toBe(true);
    expect(await R.syncStays(drum, "mews", [p])).toMatchObject({ updated: 0 }); // never goes backwards
    await R.syncStays(drum, "mews", [{ ...p, status: "checked_out" }]);
    const [room] = await systemDb().select().from(t.room).where(eq(t.room.id, birch.id));
    expect(room).toMatchObject({ occupied: false, hkStatus: "dirty" });
    expect((await systemDb().select().from(t.stay).where(eq(t.stay.externalId, "mews-1")))[0].status).toBe("checked_out");
    expect(await R.syncStays(drum, "mews", [{ ...p, status: "in_house" }])).toMatchObject({ updated: 0 }); // closed stays stay closed
    await R.syncStays(drum, "mews", [{ ...p, externalId: "mews-9", arrival: d(1), departure: d(3) }]);
    const occ = await R.occupancyAhead(drum, 4);
    expect(occ.nights[1].rooms).toBeGreaterThanOrEqual(1);
    expect(occ.rooms).toBeGreaterThanOrEqual(4);
  });
});
