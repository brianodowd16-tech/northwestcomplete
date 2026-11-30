import { localDate, payrollPeriod } from "@round/core";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { clock } from "./growth";
import { pool, systemDb } from "./index";
import { addTeamMember } from "./admin";
import { payrollData } from "./rota";
import * as t from "./schema";
import { seed } from "./seed";
import * as svc from "./services";
import { resetDatabase } from "./setup";
import * as W from "./workforce";

process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? "postgres://round:round@localhost:5432/round_test";
let mj: svc.Venue, boss: svc.Staff, ciara: svc.Staff, tom: svc.Staff;
const staff = async (id: string) => (await systemDb().select().from(t.staffUser).where(eq(t.staffUser.id, id)))[0];
const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

beforeAll(async () => {
  await seed(await resetDatabase());
  mj = await svc.venueBySlug("mj-oconnors");
  [boss] = await systemDb().select().from(t.staffUser).where(eq(t.staffUser.venueId, mj.id)).limit(1);
  ciara = await staff((await addTeamMember(mj, boss, { name: "Ciara Byrne", email: "ciara@x.ie", role: "staff" })).staffId);
  tom = await staff((await addTeamMember(mj, boss, { name: "Tom Hayes", email: "tom@x.ie", role: "staff" })).staffId);
  await systemDb().update(t.staffUser).set({ hourlyRateCents: 1500 }).where(eq(t.staffUser.venueId, mj.id));
  ciara = await staff(ciara.id); tom = await staff(tom.id);
});
afterAll(() => pool().end());

describe("breaks and timesheets", () => {
  it("records a break, ends it on clock-out, and takes it off paid hours", async () => {
    await clock(ciara, "in");
    await W.toggleBreak(ciara);
    await systemDb().update(t.staffShift).set({ breakStartedAt: new Date(Date.now() - 20 * 60_000), clockIn: new Date(Date.now() - 5 * 3_600_000) }).where(eq(t.staffShift.staffId, ciara.id));
    const out = await clock(ciara, "out");
    expect(out.breakMinutes).toBeGreaterThanOrEqual(20);
    expect(out.breakStartedAt).toBeNull();
    const d = await payrollData(mj, new Date(Date.now() - 86_400_000), new Date(Date.now() + 60_000));
    const row = payrollPeriod(d.shifts, { until: new Date(), tz: mj.timezone, sundayPremiumPct: 0, tipsCents: 0 }).find((r) => r.staffId === ciara.id)!;
    expect(row.minutes).toBeLessThanOrEqual(285); // 5h less the 20-minute break, to the quarter hour
  });

  it("matches clock-ins to the rota, flags issues, adjusts with a reason and approves", async () => {
    const today = localDate(new Date(), mj.timezone);
    const [r] = await systemDb().insert(t.rotaShift).values({ tenantId: mj.tenantId, venueId: mj.id, staffId: tom.id, startsAt: new Date(Date.now() - 6 * 3_600_000), endsAt: new Date(Date.now() - 3_600_000), published: true }).returning();
    const ts = await W.timesheets(mj, today, today);
    expect(ts.rows.find((x) => x.rotaId === r.id)!.status).toEqual(["no_show"]);
    expect(ts.rows.find((x) => x.staffId === ciara.id)!.status).toEqual(["unrostered"]);
    await expect(W.addWorked(mj, boss, { staffId: tom.id, date: today, start: "00:00", end: "00:30", breakMinutes: 0, reason: "" })).rejects.toThrow(/why/);
    const ts2 = await W.timesheets(mj, today, today);
    const ciaraRow = ts2.rows.find((x) => x.staffId === ciara.id)!;
    expect(ciaraRow.breaks).toMatchObject({ need: 15, ok: true });
    expect(ts2.toApprove).toBe(1);
    await W.adjustShift(mj, boss, ciaraRow.worked!.id, { date: today, start: "00:00", end: "05:00", breakMinutes: 0, reason: "Forgot to record break? No: test" });
    const ts3 = await W.timesheets(mj, today, today);
    expect(ts3.toApprove).toBe(0);
    expect(ts3.rows.find((x) => x.staffId === ciara.id)!.worked!.adjustNote).toContain("test");
  });
});

describe("open shifts and swaps", () => {
  it("lets staff claim an open shift and swap theirs, with manager approval writing the rota", async () => {
    const open = await W.postOpenShift(mj, { date: day(3), start: "17:00", end: "23:00", role: "bar" });
    await W.claimOffer(mj, ciara, open.id);
    await expect(W.claimOffer(mj, tom, open.id)).rejects.toThrow(/first/);
    await W.decideOffer(mj, boss, open.id, true);
    const rota = await systemDb().select().from(t.rotaShift).where(eq(t.rotaShift.staffId, ciara.id));
    expect(rota).toHaveLength(1);
    const swap = await W.offerSwap(mj, ciara, rota[0].id, "Family thing");
    await expect(W.claimOffer(mj, ciara, swap.id)).rejects.toThrow(/own/);
    await systemDb().insert(t.staffUnavailable).values({ tenantId: mj.tenantId, venueId: mj.id, staffId: tom.id, date: localDate(rota[0].startsAt, mj.timezone) });
    await expect(W.claimOffer(mj, tom, swap.id)).rejects.toThrow(/unavailable/);
    await systemDb().delete(t.staffUnavailable).where(eq(t.staffUnavailable.staffId, tom.id));
    await W.claimOffer(mj, tom, swap.id);
    await W.decideOffer(mj, boss, swap.id, true);
    expect((await systemDb().select().from(t.rotaShift).where(eq(t.rotaShift.id, rota[0].id)))[0].staffId).toBe(tom.id);
    expect(await W.offers(mj)).toHaveLength(0);
  });

  it("works out labour against sales today", async () => {
    const l = await W.labourToday(mj);
    expect(l.costCents).toBeGreaterThan(0);
    expect(l.targetPct).toBe(30);
    await W.setLabourTarget(mj, 25);
    await expect(W.setLabourTarget(mj, 2)).rejects.toThrow();
  });
});
