import { describe, expect, it } from "vitest";
import { priceCart, priceOptions, type PricedMenuItem } from "./pricing";

const coffee: PricedMenuItem = { id: "c", name: "Flat white", priceCents: 380, vatRate: 9, station: "bar", containsAlcohol: false, availableForCollect: true, active: true, soldOut: false, options: [{ name: "Milk", choices: [{ name: "Oat", priceCents: 40 }, { name: "Soy", priceCents: 40 }] }, { name: "Extras", max: 2, choices: [{ name: "Extra shot", priceCents: 50 }, { name: "Syrup", priceCents: 50 }] }] };
const steak: PricedMenuItem = { id: "s", name: "Sirloin", priceCents: 2800, vatRate: 9, station: "kitchen", containsAlcohol: false, availableForCollect: false, active: true, soldOut: false, options: [{ name: "Cooking", required: true, choices: [{ name: "Rare", priceCents: 0 }, { name: "Medium", priceCents: 0 }, { name: "Well done", priceCents: 0 }] }] };
const menu = new Map([[coffee.id, coffee], [steak.id, steak]]);

describe("priced options", () => {
  it("prices options on the server, in menu order", () => {
    expect(priceOptions(coffee, ["Extras: Extra shot", "Milk: Oat"])).toMatchObject({ extraCents: 90, label: "Oat, Extra shot", keys: ["Milk: Oat", "Extras: Extra shot"] });
  });
  it("refuses unknown choices, missing required ones and too many", () => {
    expect(() => priceOptions(coffee, ["Milk: Goat"])).toThrow(/isn't available/);
    expect(() => priceOptions(coffee, ["Milk: Oat", "Milk: Soy"])).toThrow(/up to 1 milk/);
    expect(() => priceOptions(steak, [])).toThrow(/choose cooking/);
  });
  it("keeps different options on separate lines and merges the same ones", () => {
    const c = priceCart(menu, [{ menuItemId: "c", qty: 1, options: ["Milk: Oat"] }, { menuItemId: "c", qty: 1 }, { menuItemId: "c", qty: 2, options: ["Milk: Oat"] }, { menuItemId: "s", qty: 1, options: ["Cooking: Rare"] }], "table");
    expect(c.lines.map((l) => [l.name, l.qty, l.unitPriceCents, l.grossCents])).toEqual([["Flat white (Oat)", 3, 420, 1260], ["Flat white", 1, 380, 380], ["Sirloin (Rare)", 1, 2800, 2800]]);
    expect(c.grossCents).toBe(4440);
    expect(c.vat9Cents).toBe(c.lines.reduce((s, l) => s + l.vatCents, 0));
  });
});

import { optionsText, parseOptions } from "./pricing";
describe("options as managers type them", () => {
  it("parses and round-trips groups, prices, required and maximums", () => {
    const text = "Milk: Oat +0.40, Soy +0.40\nCooking*: Rare, Medium, Well done\nExtras (up to 2): Extra shot +€0.50, Syrup +0.5";
    const g = parseOptions(text);
    expect(g).toEqual([
      { name: "Milk", choices: [{ name: "Oat", priceCents: 40 }, { name: "Soy", priceCents: 40 }] },
      { name: "Cooking", required: true, choices: [{ name: "Rare", priceCents: 0 }, { name: "Medium", priceCents: 0 }, { name: "Well done", priceCents: 0 }] },
      { name: "Extras", max: 2, choices: [{ name: "Extra shot", priceCents: 50 }, { name: "Syrup", priceCents: 50 }] },
    ]);
    expect(parseOptions(optionsText(g))).toEqual(g);
    expect(parseOptions("")).toEqual([]);
  });
  it("explains mistakes", () => {
    expect(() => parseOptions("Oat +0.40")).toThrow(/Group: Choice/);
    expect(() => parseOptions("Milk: Oat, oat")).toThrow(/twice/);
    expect(() => parseOptions("Extras (up to 5): A, B")).toThrow(/between 1 and 2/);
  });
});
