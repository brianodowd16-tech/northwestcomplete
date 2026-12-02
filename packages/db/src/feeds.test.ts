import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addTillProducts, saveExternalFixTasks, saveMarketmanStock, saveTillDays } from "./feeds";
import { profitReport, recipes, stockLevels } from "./inventory";
import { completeTask, tasks } from "./maintenance";
import { staffByEmail, venueBySlug, type Venue } from "./services";
import { pool } from "./index";
import { seed } from "./seed";
import { resetDatabase } from "./setup";

process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? "postgres://round:round@localhost:5432/round_test";

let venue: Venue;
beforeAll(async () => {
  await seed(await resetDatabase());
  venue = (await venueBySlug("mj-oconnors"))!;
});
afterAll(() => pool().end());

describe("Revolut POS, MarketMan and Snapfix feeds", () => {
  it("adds unknown till products hidden, then imports a trading day with Revolut's takings and VAT", async () => {
    const r = await addTillProducts(venue, [{ name: "Pint Feeds Stout", priceCents: 640, vatRate: 23 }, { name: "Feeds Toastie", priceCents: 900, vatRate: 9 }]);
    expect(r.added).toBe(2);
    expect((await addTillProducts(venue, [{ name: "Pint Feeds Stout", priceCents: 650, vatRate: 23 }])).repriced).toBe(1);
    const menu = (await recipes(venue)).map((x) => x.menuItem).filter((m) => m.name.startsWith("Pint Feeds") || m.name === "Feeds Toastie");
    expect(menu.every((m) => !m.active)).toBe(true);
    expect(menu.find((m) => m.name === "Pint Feeds Stout")).toMatchObject({ containsAlcohol: true, station: "bar", priceCents: 650 });
    expect(menu.find((m) => m.name === "Feeds Toastie")).toMatchObject({ containsAlcohol: false, station: "kitchen", vatRate: 9 });
  });

  it("brings MarketMan costs in and suggests a pint recipe, which then costs the till sales", async () => {
    const r = await saveMarketmanStock(venue, [
      { ID: 1, Name: "FEEDS STOUT KEG 50LT", CategoryName: "Beers", BOMPrice: 206 },
      { ID: 2, Name: "HAND TOWEL", CategoryName: "Linen", BOMPrice: 1 },
    ]);
    expect(r.created).toBe(1);
    expect(r.recipes).toBeGreaterThanOrEqual(1);
    const pint = (await recipes(venue)).find((x) => x.menuItem.name === "Pint Feeds Stout")!;
    expect(pint.lines[0]).toMatchObject({ qty: 568 });
    expect((await saveMarketmanStock(venue, [{ ID: 1, Name: "FEEDS STOUT KEG 50LT", CategoryName: "Beers", BOMPrice: 210 }])).updated).toBe(1);

    await saveTillDays(venue, [{ date: "2026-11-20", lines: [{ name: "Pint Feeds Stout", qty: 10, grossCents: 6000, vatRate: 23 }] }], "revolut_pos");
    const keg = (await stockLevels(venue)).items.find((s) => s.name === "FEEDS STOUT KEG 50LT")!;
    expect(keg.onHand).toBe(-5680);
    const p = (await profitReport(venue, new Date("2026-11-20T00:00:00Z"), new Date("2026-11-21T00:00:00Z"))).items.find((i) => i.name === "Pint Feeds Stout")!;
    expect(p).toMatchObject({ tillQty: 10, netCents: 6000 - 1122 }); // what Revolut took (a discount), less 23% VAT
    // re-importing the day replaces it
    await saveTillDays(venue, [{ date: "2026-11-20", lines: [{ name: "Pint Feeds Stout", qty: 4, grossCents: 2600, vatRate: 23 }] }], "revolut_pos");
    expect((await stockLevels(venue)).items.find((s) => s.name === "FEEDS STOUT KEG 50LT")!.onHand).toBe(-2272);
  });

  it("keeps Snapfix tasks in step and read-only", async () => {
    const first = await saveExternalFixTasks(venue, [
      { externalId: "snapfix:t1", title: "Lodge 7 door sticking", group: "Reported Maintenance", status: "open", priority: "normal" },
      { externalId: "snapfix:t2", title: "Already done", group: "Electrical", status: "done", priority: "normal" },
    ]);
    expect(first).toEqual({ added: 1, updated: 0 });
    const task = (await tasks(venue)).find((x) => x.task.title === "Lodge 7 door sticking")!.task;
    expect(task.reporterName).toBe("Snapfix · Reported Maintenance");
    const staff = (await staffByEmail("staff@mjoconnors.example"))!;
    await expect(completeTask(venue, staff, task.id, {})).rejects.toThrow(/Snapfix/);
    expect(await saveExternalFixTasks(venue, [{ externalId: "snapfix:t1", title: "Lodge 7 door sticking", group: "Reported Maintenance", status: "done", priority: "urgent" }])).toEqual({ added: 0, updated: 1 });
    expect((await tasks(venue, { done: true })).find((x) => x.task.title === "Lodge 7 door sticking")?.task).toMatchObject({ status: "done", doneBy: "Snapfix" });
  });
});
