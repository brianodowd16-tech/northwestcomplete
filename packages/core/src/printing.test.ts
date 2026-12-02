import { describe, expect, it } from "vitest";
import { docketText, PRINT_COLS } from "./printing";

describe("printed dockets", () => {
  it("prints the order, table, wrapped lines and notes within 42 columns", () => {
    const t = docketText({ venue: "Drumhierny", station: "kitchen", orderNumber: 57, table: 12, channel: "table", at: new Date("2026-12-02T19:05:00Z"), timezone: "Europe/Dublin", lines: [{ qty: 2, name: "Sirloin (Medium rare, Pepper sauce, Extra onion rings and a very long side)" }, { qty: 1, name: "Fish & chips", note: "coeliac: no batter, grilled please" }], idCheck: false });
    const rows = t.trimEnd().split("\n");
    expect(rows.slice(0, 3)).toEqual(["Drumhierny", "KITCHEN  #57  19:05", "TABLE 12"]);
    expect(rows.every((r) => r.length <= PRINT_COLS)).toBe(true);
    expect(t).toContain("2 x Sirloin (Medium rare, Pepper sauce,");
    expect(t).toContain("    NOTE: coeliac: no batter, grilled\n    please");
    expect(docketText({ venue: "MJ's", station: "bar", orderNumber: 3, table: null, channel: "collect", at: new Date(), timezone: "Europe/Dublin", lines: [{ qty: 1, name: "Pint of stout" }], idCheck: true })).toMatch(/COLLECT AT BAR[\s\S]*ID CHECK NEEDED/);
  });
});
