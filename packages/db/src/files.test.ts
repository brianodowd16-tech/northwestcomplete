import { COURSES } from "@round/core";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addTeamMember } from "./admin";
import * as F from "./files";
import { pool, systemDb } from "./index";
import { readSop, saveSop } from "./knowhow";
import { completeCourse } from "./safety";
import * as t from "./schema";
import { seed } from "./seed";
import * as svc from "./services";
import { resetDatabase } from "./setup";
import { staffTodo } from "./todo";

process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? "postgres://round:round@localhost:5432/round_test";
let drum: svc.Venue, mj: svc.Venue, boss: svc.Staff, aoife: svc.Staff, liam: svc.Staff, mjStaff: svc.Staff;
const staff = async (id: string) => (await systemDb().select().from(t.staffUser).where(eq(t.staffUser.id, id)))[0];
const PDF = "data:application/pdf;base64," + Buffer.from("%PDF-1.7 hello").toString("base64");
const at = (days: number, h: number) => { const d = new Date(); d.setUTCDate(d.getUTCDate() + days); d.setUTCHours(h, 0, 0, 0); return d; };

beforeAll(async () => {
  await seed(await resetDatabase());
  drum = await svc.venueBySlug("drumhierny");
  mj = await svc.venueBySlug("mj-oconnors");
  [boss] = await systemDb().select().from(t.staffUser).where(eq(t.staffUser.venueId, drum.id)).limit(1);
  [mjStaff] = await systemDb().select().from(t.staffUser).where(eq(t.staffUser.venueId, mj.id)).limit(1);
  aoife = await staff((await addTeamMember(drum, boss, { name: "Aoife Brennan", email: "aoife@drum.ie", role: "staff" })).staffId);
  liam = await staff((await addTeamMember(drum, boss, { name: "Liam Walsh", email: "liam@drum.ie", role: "staff" })).staffId);
});
afterAll(() => pool().end());

describe("employee files", () => {
  it("lets HR and the employee add documents, and keeps files private", async () => {
    const policy = await F.uploadDocument(drum, boss, { staffId: aoife.id, category: "policy", title: "Staff handbook 2027", dataUrl: PDF, fileName: "handbook.pdf", needsAck: true });
    await expect(F.uploadDocument(drum, aoife, { staffId: aoife.id, category: "contract", title: "x", dataUrl: PDF, fileName: "x.pdf" })).rejects.toThrow(/HR adds/);
    const cert = await F.uploadDocument(drum, aoife, { staffId: aoife.id, category: "certificate", title: "First aid", dataUrl: PDF, fileName: "fa.pdf", expiresOn: "2029-06-01" });
    await expect(F.uploadDocument(drum, liam, { staffId: aoife.id, category: "other", title: "x", dataUrl: PDF, fileName: "x.pdf" })).rejects.toThrow(/Not found/);
    await expect(F.employeeFile(drum, liam, aoife.id)).rejects.toThrow(/Not found/);
    expect(await F.documentFile(drum, liam, cert.id).catch(() => null)).toBeNull();
    expect((await F.documentFile(drum, aoife, cert.id))?.mime).toBe("application/pdf");
    await expect(F.employeeFile(mj, mjStaff, aoife.id)).rejects.toThrow(/Not found/);
    expect((await staffTodo(drum, aoife)).map((i) => i.key)).toContain("docs");
    await expect(F.signOff(drum, boss, { staffId: aoife.id, kind: "document", ref: policy.id })).rejects.toThrow(/acknowledged/);
    await F.acknowledgeDocument(drum, aoife, policy.id);
    await F.signOff(drum, boss, { staffId: aoife.id, kind: "document", ref: policy.id });
    await expect(F.deleteDocument(drum, aoife, policy.id)).rejects.toThrow(/HR/);
    await F.deleteDocument(drum, aoife, cert.id); // her own upload, not signed off
  });

  it("lets HR sign off SOPs and courses once they're done", async () => {
    const sop = await saveSop(drum, { title: "Wedding room turnaround", category: "rooms", body: "1. Strip tables…" });
    await expect(F.signOff(drum, boss, { staffId: aoife.id, kind: "sop", ref: `${sop.id}@1` })).rejects.toThrow(/haven't read/);
    await readSop(drum, aoife, sop.id);
    await F.signOff(drum, boss, { staffId: aoife.id, kind: "sop", ref: `${sop.id}@1` });
    await expect(F.signOff(drum, aoife, { staffId: aoife.id, kind: "sop", ref: `${sop.id}@1` })).rejects.toThrow(/HR/);
    await completeCourse(drum, aoife, "allergens", COURSES.allergens.quiz.map((q) => q.answer));
    await F.signOff(drum, boss, { staffId: aoife.id, kind: "course", ref: "allergens" });
    const file = await F.employeeFile(drum, aoife, aoife.id);
    expect(file.sops[0]).toMatchObject({ read: true, signoff: expect.objectContaining({ by: boss.name }) });
    expect(file.courses.find((c) => c.key === "allergens")).toMatchObject({ status: "valid", signoff: expect.anything() });
    expect(file.documents[0]).toMatchObject({ title: "Staff handbook 2027", signoff: expect.anything() });
  });
});

describe("function sheets", () => {
  it("shares a wedding with the staff rostered on it, asks them to read each version", async () => {
    await systemDb().insert(t.rotaShift).values([
      { tenantId: drum.tenantId, venueId: drum.id, staffId: aoife.id, startsAt: at(5, 11), endsAt: at(5, 23), published: true },
      { tenantId: drum.tenantId, venueId: drum.id, staffId: liam.id, startsAt: at(6, 11), endsAt: at(6, 19), published: true },
    ]);
    const w = await F.saveFunction(drum, boss, { kind: "wedding", title: "Murphy–Kelly wedding", client: "Sarah Murphy", startsAt: at(5, 13), endsAt: at(5, 23), guests: 140, details: "14:00 ceremony in the woods…", dietary: "3 coeliac, 1 nut allergy", file: { dataUrl: PDF, fileName: "function-sheet.pdf" } });
    await expect(F.saveFunction(drum, aoife, { kind: "corporate", title: "x", startsAt: at(1, 9), endsAt: at(1, 17), guests: 10 })).rejects.toThrow(/Managers/);
    expect((await F.functions(drum, aoife)).map((f) => f.title)).toEqual(["Murphy–Kelly wedding"]);
    expect(await F.functions(drum, liam)).toEqual([]);
    await expect(F.functionFile(drum, liam, w.id)).rejects.toThrow(/Not found/);
    expect((await F.functionFile(drum, aoife, w.id))?.fileName).toBe("function-sheet.pdf");
    expect((await staffTodo(drum, aoife)).map((i) => i.key)).toContain("functions");
    await F.markFunctionRead(drum, aoife, w.id);
    expect(await F.functionsToRead(drum, aoife)).toEqual([]);
    await F.saveFunction(drum, boss, { id: w.id, kind: "wedding", title: "Murphy–Kelly wedding", startsAt: at(5, 13), endsAt: at(5, 23), guests: 150, extraStaff: [liam.id] });
    expect((await F.functionsToRead(drum, aoife)).length).toBe(1); // new version
    const mine = (await F.functions(drum, boss))[0];
    expect(mine.sharedWith.map((s) => s.name).sort()).toEqual(["Aoife Brennan", "Liam Walsh"]);
    expect((await F.functions(drum, liam)).length).toBe(1); // added by hand
  });
});
