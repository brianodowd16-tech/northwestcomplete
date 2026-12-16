import { describe, expect, it } from "vitest";
import { FEATURES } from "./features";
import { checkInvoicePayToken, invoicePayToken, cleanModules, featuresFor, modulesFor, MODULES, PLAN_MODULES, quote } from "./plans";

describe("plans and pricing", () => {
  it("prices Essentials alone and with modules, adding 23% VAT", () => {
    expect(quote({ modules: [], venues: 1 })).toMatchObject({ monthlyExVatCents: 7900, vatCents: 1817, monthlyIncVatCents: 9717 });
    const q = quote({ modules: ["books", "hotel"], venues: 1 });
    expect(q.monthlyExVatCents).toBe(7900 + 3900 + 9900);
    expect(q.lines.map((l) => l.key)).toEqual(["essentials", "books", "hotel"]);
  });

  it("gives 10% off from 3 venues and 20% from 10", () => {
    expect(quote({ modules: ["books"], venues: 3 })).toMatchObject({ discountPct: 10, monthlyExVatCents: Math.round(11800 * 3 * 0.9), perVenueBilledCents: 10620 });
    expect(quote({ modules: [], venues: 10 }).discountPct).toBe(20);
    expect(() => quote({ modules: [], venues: 0 })).toThrow(/Venues/);
  });

  it("maps modules to real features and refuses unknown ones", () => {
    for (const m of PLAN_MODULES) for (const f of MODULES[m].features) expect(f in FEATURES).toBe(true);
    expect(featuresFor(["books", "people", "books"])).toEqual(["books", "spending", "rota", "payroll"]);
    expect(cleanModules("books, stock")).toEqual(["books", "stock"]);
    expect(() => cleanModules(["books", "rockets"])).toThrow(/Unknown module: rockets/);
    expect(modulesFor(["books", "rota"])).toEqual(["books", "people"]);
  });
});

describe("invoice pay links", () => {
  it("accepts only the token for that invoice and secret", () => {
    const tok = invoicePayToken("inv-1", "secret-secret-123");
    expect(checkInvoicePayToken("inv-1", tok, "secret-secret-123")).toBe(true);
    expect(checkInvoicePayToken("inv-2", tok, "secret-secret-123")).toBe(false);
    expect(checkInvoicePayToken("inv-1", tok, "another-secret-xx")).toBe(false);
    expect(checkInvoicePayToken("inv-1", "", "secret-secret-123")).toBe(false);
  });
});
