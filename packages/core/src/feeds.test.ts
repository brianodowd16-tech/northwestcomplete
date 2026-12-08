import { describe, expect, it } from "vitest";
import { guessMenuItem, lineVatRate, marketmanStock, packMl, revolutPosDays, revolutProducts, servingFor, snapfixGroupsFor, snapfixTask, suggestRecipe, type RevolutPosOrder } from "./feeds";

const line = (name: string, unit: number, qty: number, rate: 9 | 23) => {
  const total = unit * qty, tax = total - Math.round((total * 100) / (100 + rate));
  return { name, unit_price_amount: unit, quantity: { value: qty }, total_amount: total, taxes: [{ name: rate === 9 ? "Reduced 9.0 VAT" : "Standard VAT", amount: tax }] };
};
const order = (id: string, at: string, lines: RevolutPosOrder["line_items"], extra: Partial<RevolutPosOrder> = {}): RevolutPosOrder => ({ id, type: "payment", state: "completed", created_at: at, amount: lines!.reduce((s, l) => s + l.total_amount, 0), line_items: lines, ...extra });

describe("Revolut POS", () => {
  it("reads the VAT rate Revolut charged", () => {
    expect(lineVatRate(line("Cappuccino", 400, 1, 9))).toBe(9);
    expect(lineVatRate(line("Pint Guinness", 640, 2, 23))).toBe(23);
    expect(lineVatRate({ name: "x", unit_price_amount: 100, quantity: { value: 1 }, total_amount: 100, taxes: [{ name: "Reduced 9.0 VAT", amount: 0 }] })).toBe(9);
  });

  it("groups completed sales by trading day in the venue's time zone, leaving out custom amounts", () => {
    const r = revolutPosDays(
      [
        order("a", "2026-11-10T23:30:00Z", [line("Pint Guinness", 640, 2, 23)]), // 10 Nov in Dublin (winter = UTC)
        order("b", "2026-11-10T10:00:00Z", [line("Pint Guinness", 640, 1, 23), line("Cappuccino", 400, 1, 9)]),
        order("c", "2026-11-11T09:00:00Z", [line("Custom amount", 17500, 1, 23)]),
        order("k", "2026-11-10T20:00:00Z", [line("Custom amount", 3800, 1, 23)]),
        order("d", "2026-11-11T09:30:00Z", [line("Latte", 400, 1, 9)], { state: "cancelled" }),
      ],
      "Europe/Dublin",
    );
    expect(r.days[0].lines).toEqual(expect.arrayContaining([{ name: "Pint Guinness", qty: 3, grossCents: 1920, vatRate: 23 }, { name: "Cappuccino", qty: 1, grossCents: 400, vatRate: 9 }, { name: "Keyed amount", qty: 1, grossCents: 3800, vatRate: 23 }]));
    expect(r).toMatchObject({ skipped: 1, skippedCents: 17500 });
  });

  it("scales a discounted bill to what was paid", () => {
    const o = order("e", "2026-11-12T12:00:00Z", [line("Glass Prosecco", 950, 2, 23), { name: "Discount", unit_price_amount: 0, quantity: { value: 0 }, total_amount: -950 }]);
    o.amount = 950;
    expect(revolutPosDays([o], "Europe/Dublin").days[0].lines[0]).toMatchObject({ qty: 2, grossCents: 950 });
  });

  it("lists products at their latest price", () => {
    const p = revolutProducts([order("a", "2026-11-01T10:00:00Z", [line("Latte", 380, 1, 9)]), order("b", "2026-11-20T10:00:00Z", [line("Latte", 400, 1, 9), line("Custom amount", 500, 1, 23)])]);
    expect(p).toEqual([{ name: "Latte", priceCents: 400, vatRate: 9 }]);
  });

  it("guesses station and alcohol for new menu items", () => {
    expect(guessMenuItem("Pint Guinness", 23)).toEqual({ station: "bar", containsAlcohol: true });
    expect(guessMenuItem("Corona 0.0", 23).containsAlcohol).toBe(false);
    expect(guessMenuItem("Chicken Pesto Toastie", 9)).toEqual({ station: "kitchen", containsAlcohol: false });
    expect(guessMenuItem("Cappuccino", 9)).toEqual({ station: "bar", containsAlcohol: false });
  });
});

describe("MarketMan", () => {
  it("reads pack sizes", () => {
    expect(packMl("GUINNESS KEG 50LT")).toBe(50000);
    expect(packMl("GORDON'S GIN 1LT X 12")).toBe(1000);
    expect(packMl("Alba Luna Prosecco 75cl")).toBe(750);
    expect(packMl("CORONA 330ML")).toBe(330);
    expect(packMl("Cookie")).toBeNull();
  });

  it("turns items into stock items, skipping linen and laundry", () => {
    expect(marketmanStock({ ID: 1, Name: "GUINNESS KEG 50LT", CategoryName: "Beers", BOMPrice: 206 })).toEqual({ name: "GUINNESS KEG 50LT", category: "Beers", unit: "ml", packSize: 50000, packName: "keg", packCostCents: 20600 });
    expect(marketmanStock({ ID: 2, Name: "CORONA 330ML", CategoryName: "Beers", BOMPrice: 1.0625 })).toMatchObject({ unit: "each", packSize: 1, packCostCents: 106 });
    expect(marketmanStock({ ID: 3, Name: "HAND TOWEL WHITE", CategoryName: "Linen", BOMPrice: 0.61 })).toBeNull();
    expect(marketmanStock({ ID: 4, Name: "Old", BOMPrice: 1, IsDeleted: true })).toBeNull();
  });

  const stock = [
    { id: "keg", name: "GUINNESS KEG 50LT", unit: "ml" as const, packSize: 50000, packCostCents: 20600, category: "Beers" },
    { id: "gin", name: "GORDON'S GIN 1LT X 12", unit: "ml" as const, packSize: 1000, packCostCents: 2376, category: "Spirits" },
    { id: "cor", name: "CORONA 330ML", unit: "each" as const, packSize: 1, packCostCents: 106, category: "Beers" },
    { id: "lem", name: "SCH WHITE LEMONADE BABY", unit: "each" as const, packSize: 1, packCostCents: 41, category: "Mixers" },
  ];

  it("costs a pint, a measure and a bottle", () => {
    expect(servingFor("Pint Guinness", stock[0])).toBe(568);
    expect(servingFor("Gordons Gin", stock[1])).toBe(35);
    expect(suggestRecipe({ name: "Pint Guinness", priceCents: 640, vatRate: 23 }, stock)).toEqual({ stockItemId: "keg", qty: 568, costCents: 234 });
    expect(suggestRecipe({ name: "Gordons Gin", priceCents: 600, vatRate: 23 }, stock)).toEqual({ stockItemId: "gin", qty: 35, costCents: 83 });
    expect(suggestRecipe({ name: "Btl Corona", priceCents: 650, vatRate: 23 }, stock)).toEqual({ stockItemId: "cor", qty: 1, costCents: 106 });
  });

  it("doesn't guess when a word is missing", () => {
    expect(suggestRecipe({ name: "Small white", priceCents: 700, vatRate: 23 }, stock)).toBeNull(); // a glass of wine, not lemonade
    expect(suggestRecipe({ name: "Cookie", priceCents: 300, vatRate: 9 }, stock)).toBeNull();
  });
});

describe("Snapfix", () => {
  it("maps colours to status", () => {
    expect(snapfixTask({ uuid: "u1", title: "Lodge 7 door sticking", status: { name: "Red" } }, "Reported Maintenance")).toEqual({ externalId: "snapfix:u1", title: "Lodge 7 door sticking", group: "Reported Maintenance", status: "open", priority: "normal" });
    expect(snapfixTask({ uuid: "u2", title: "Boiler", priorityLevel: 2, status: { name: "Amber" } }, "Electrical")).toMatchObject({ status: "doing", priority: "urgent" });
    expect(snapfixTask({ uuid: "u3", largeTitle: "Done job", status: { name: "Green" } }, "X")).toMatchObject({ status: "done", title: "Done job" });
    expect(snapfixTask({ uuid: "u4", title: " " }, "X")).toBeNull();
  });

  it("picks groups by name", () => {
    const g = [{ uuid: "1", name: "Reported Maintenance" }, { uuid: "2", name: "MJ’s Electrical" }, { uuid: "3", name: "Cafe" }];
    expect(snapfixGroupsFor(g, ["mj"]).map((x) => x.uuid)).toEqual(["2"]);
    expect(snapfixGroupsFor(g, ["maintenance", "electrical"]).map((x) => x.uuid)).toEqual(["1", "2"]);
    expect(snapfixGroupsFor(g, [])).toHaveLength(3);
  });
});

import { parsePayRunsCsv } from "./ledger";
describe("bureau pay runs", () => {
  const head = "period_start,period_end,pay_date,gross_cents,paye_cents,usc_cents,employee_prsi_cents,other_deductions_cents,net_cents,employer_prsi_cents";
  it("reads totals, allowing a tax refund week", () => {
    const r = parsePayRunsCsv(`${head}\n2026-11-09,2026-11-15,2026-11-17,1060240,-1887,49,30471,0,1031607,117083\n`);
    expect(r[0]).toMatchObject({ periodEnd: "2026-11-15", payeCents: -1887, netCents: 1031607, tipsCents: 0 });
  });
  it("refuses runs that don't add up, or personal columns", () => {
    expect(() => parsePayRunsCsv(`${head}\n2026-11-09,2026-11-15,2026-11-17,1000,0,0,0,0,999,0`)).toThrow(/out by/);
    expect(() => parsePayRunsCsv(`${head},pps\n2026-11-09,2026-11-15,2026-11-17,1000,0,0,0,0,1000,0,1234567T`)).toThrow(/PPS/);
    expect(() => parsePayRunsCsv("gross_cents\n1")).toThrow(/columns/);
  });
});
