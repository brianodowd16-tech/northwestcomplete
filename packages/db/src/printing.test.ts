import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addTeamMember, saveTranslations } from "./admin";
import * as G from "./group";
import { pool, systemDb } from "./index";
import * as P from "./printing";
import * as t from "./schema";
import { seed } from "./seed";
import * as svc from "./services";
import { resetDatabase } from "./setup";
import * as till from "./till";

process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? "postgres://round:round@localhost:5432/round_test";
let mj: svc.Venue, boss: svc.Staff, ids: Record<string, string>;

beforeAll(async () => {
  await seed(await resetDatabase());
  mj = await svc.venueBySlug("mj-oconnors");
  boss = (await svc.staffByEmail("staff@mjoconnors.example"))!;
  ids = Object.fromEntries((await svc.menu(mj)).flatMap((c) => c.items).map((i) => [i.name, i.id]));
});
afterAll(() => pool().end());

describe("cloud printing", () => {
  it("prints each kitchen docket once, with options and notes, and reprints on request", async () => {
    const { token } = await P.addPrinter(mj, boss, { name: "Pass", station: "kitchen" });
    expect(await P.pollPrinter("x".repeat(30))).toBeNull();
    expect(await P.pollPrinter(token)).toEqual({ jobReady: false, jobToken: null });
    const sale = await till.ringUpSale(mj, boss, { key: "print-0001", lines: [{ menuItemId: ids["Fish & chips"], qty: 2, options: ["Sides: Mushy peas"] }, { menuItemId: ids["Pint of stout"], qty: 1 }], method: "card", tableNumber: 9 });
    const poll = await P.pollPrinter(token);
    expect(poll!.jobReady).toBe(true);
    const text = (await P.printJob(token, poll!.jobToken!))!;
    expect(text).toContain(`KITCHEN  #${sale.order.number}`);
    expect(text).toContain("TABLE 9");
    expect(text).toContain("2 x Fish & chips (Mushy peas)");
    expect(text).not.toContain("stout"); // bar lines stay off the kitchen docket
    await P.confirmPrinted(token, poll!.jobToken!, true);
    expect((await P.pollPrinter(token))!.jobReady).toBe(false);
    await P.reprint(mj, poll!.jobToken!);
    expect((await P.pollPrinter(token))!.jobToken).toBe(poll!.jobToken);
    expect((await P.printers(mj))[0].lastSeenAt).not.toBeNull();
  });
});

describe("groups and translations", () => {
  it("lets a manager open the client's other venues only where they're a manager", async () => {
    expect(await G.switchTarget(boss, "drumhierny")).toBeNull(); // different client
    const venues = await G.myVenues(boss);
    expect(venues.map((v) => v.slug)).toEqual(["mj-oconnors"]);
    const rows = await G.groupOverview(boss);
    expect(rows[0]).toMatchObject({ slug: "mj-oconnors", current: true });
    const { staffId } = await addTeamMember(mj, boss, { name: "Floor", email: "floor@mj.ie", role: "staff" });
    const [floor] = await systemDb().select().from(t.staffUser).where(eq(t.staffUser.id, staffId));
    expect(await G.switchTarget(floor, "mj-oconnors")).toBeNull(); // staff can't switch
  });
  it("saves menu translations for this venue's items only", async () => {
    const n = await saveTranslations(mj, "fr", { [ids["Fish & chips"]]: { name: "Poisson-frites", description: "Cabillaud pané" }, "00000000-0000-0000-0000-000000000000": { name: "x" } });
    expect(n).toBe(1);
    const [row] = await systemDb().select().from(t.menuItem).where(eq(t.menuItem.id, ids["Fish & chips"]));
    expect(row.translations.fr).toEqual({ name: "Poisson-frites", description: "Cabillaud pané" });
    await expect(saveTranslations(mj, "xx", {})).rejects.toThrow(/language/);
  });
});
