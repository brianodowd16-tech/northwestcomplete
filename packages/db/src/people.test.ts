import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { pool, systemDb } from "./index";
import * as P from "./people";
import { pruneData } from "./platform";
import * as t from "./schema";
import { seed } from "./seed";
import * as svc from "./services";
import { resetDatabase } from "./setup";

process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? "postgres://round:round@localhost:5432/round_test";
let mj: svc.Venue, boss: svc.Staff;
const staffById = async (id: string) => (await systemDb().select().from(t.staffUser).where(eq(t.staffUser.id, id)))[0];

beforeAll(async () => {
  await seed(await resetDatabase());
  mj = await svc.venueBySlug("mj-oconnors");
  [boss] = await systemDb().select().from(t.staffUser).where(eq(t.staffUser.venueId, mj.id)).limit(1);
});
afterAll(() => pool().end());

describe("hiring to onboarding", () => {
  let newbie: svc.Staff;
  it("takes an application from the jobs page and hires", async () => {
    const post = await P.savePost(mj, { title: "Bar staff (weekends)", pay: "€14.50/h" });
    await expect(P.applyForJob(mj, { postId: post.id, name: "Aoife", email: "aoife@x.ie", phone: "0871234567", consent: false })).rejects.toThrow(/Tick/);
    const a = await P.applyForJob(mj, { postId: post.id, name: "Aoife Brennan", email: "aoife@x.ie", phone: "0871234567", consent: true });
    await P.setStage(mj, a.id, "interview");
    const added = await P.hire(mj, boss, a.id);
    newbie = await staffById(added.staffId);
    expect((await P.applications(mj))[0].a.stage).toBe("hired");
    await P.setPostOpen(mj, post.id, false);
    await expect(P.applyForJob(mj, { postId: post.id, name: "X", email: "x@x.ie", phone: "0870000000", consent: true })).rejects.toThrow(/closed/);
  });

  it("issues and signs a contract, records right to work, tracks onboarding", async () => {
    const c = await P.issueContract(mj, boss, newbie.id, { employerAddress: "Main St, Ballyhaunis", jobTitle: "Bar staff", startDate: "2026-12-01", endDate: null, hourlyRateCents: 1450, weeklyHours: 25, probationMonths: 6 });
    expect(c.text).toContain("Aoife Brennan");
    await expect(P.signContract(mj, newbie, c.id, "A Brennan")).rejects.toThrow(/exactly/);
    expect((await P.signContract(mj, newbie, c.id, "aoife brennan")).signedAt).toBeTruthy();
    await expect(P.setRightToWork(mj, boss, newbie.id, "stamp2", null)).rejects.toThrow(/expires/);
    await P.setRightToWork(mj, boss, newbie.id, "stamp2", new Date(Date.now() + 14 * 86_400_000).toISOString().slice(0, 10)); // expiring soon, whatever today is
    expect((await P.peopleHealth(mj)).map((a) => a.key)).toEqual(["people:rtw"]);
    const me = (await P.peopleOverview(mj)).find((r) => r.id === newbie.id)!;
    expect(me.steps.find((s) => s.key === "contract")!.done).toBe(true);
    expect(me.steps.find((s) => s.key === "rtw")!.done).toBe(true);
    expect(me.rtwSoon).toBe(true);
  });

  it("books leave onto the rota and back off", async () => {
    const from = new Date(Date.now() + 10 * 86_400_000).toISOString().slice(0, 10), to = new Date(Date.now() + 12 * 86_400_000).toISOString().slice(0, 10);
    const r = await P.requestLeave(mj, newbie, { kind: "annual", from, to });
    expect(r.days).toBe(3);
    await P.decideLeave(mj, boss, r.id, true);
    await expect(P.decideLeave(mj, boss, r.id, false)).rejects.toThrow(/decided/);
    const off = () => systemDb().select().from(t.staffUnavailable).where(eq(t.staffUnavailable.staffId, newbie.id));
    expect(await off()).toHaveLength(3);
    expect((await P.leaveSummary(mj, newbie.id)).annualDaysBooked).toBe(3);
    await P.cancelLeave(mj, newbie, r.id);
    expect(await off()).toHaveLength(0);
  });

  it("runs the noticeboard with must-reads and shout-outs", async () => {
    await expect(P.addPost(mj, newbie, { kind: "must_read", body: "x" })).rejects.toThrow(/managers/);
    const hb = await P.addPost(mj, boss, { kind: "must_read", title: "Staff handbook", body: "Be kind." });
    await P.addPost(mj, newbie, { kind: "shoutout", body: "Thanks for covering!", toStaffId: boss.id });
    expect((await P.peopleOverview(mj)).find((r) => r.id === newbie.id)!.mustReadLeft).toBe(1);
    await P.markRead(mj, newbie, hb.id);
    const b = await P.board(mj, newbie.id);
    expect(b.posts.find((p) => p.id === hb.id)).toMatchObject({ read: true, readBy: 1 });
    expect(b.posts.find((p) => p.kind === "shoutout")!.to).toBe(boss.name);
  });

  it("deletes old unsuccessful applications", async () => {
    const post = await P.savePost(mj, { title: "Chef" });
    const a = await P.applyForJob(mj, { postId: post.id, name: "Old", email: "o@x.ie", phone: "0870000001", consent: true });
    await systemDb().update(t.jobApplication).set({ updatedAt: new Date(Date.now() - 200 * 86_400_000) }).where(eq(t.jobApplication.id, a.id));
    expect((await pruneData()).applicants).toBe(1);
  });
});
