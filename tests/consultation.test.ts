import { describe, expect, it } from "vitest";
import { STEPS, describeAnswers, matchProducts, nextStep, productTags, recommend, stepsFor } from "@/lib/consultation";
import { enabledFulfilment, getFulfilment } from "@/lib/fulfilment";

describe("consultation flow", () => {
  it("walks every step for a stove project", () => {
    expect(nextStep({})?.id).toBe("project");
    expect(nextStep({ project: "stove" })?.id).toBe("fuel");
    expect(nextStep({ project: "stove", fuel: "wood", home: "chimney", room: "medium", timing: "soon" })).toBeNull();
    expect(stepsFor({ project: "stove" })).toHaveLength(STEPS.length);
  });

  it("finishes straight away for servicing, and skips house questions for outdoor", () => {
    expect(nextStep({ project: "service" })).toBeNull();
    expect(stepsFor({ project: "outdoor" }).map((s) => s.id)).toEqual(["project", "timing"]);
  });

  it("gives chimney, Ecodesign and CO advice for a wood stove in an older home", () => {
    const r = recommend({ project: "stove", fuel: "wood", home: "chimney", room: "medium", timing: "soon" });
    expect(r.title).toBe("A wood or multi-fuel stove for an older home with a chimney");
    expect(r.output).toBe("around 3–5 kW");
    expect(r.priority).toBe("high");
    expect(r.points.join(" ")).toMatch(/liner/);
    expect(r.points.join(" ")).toMatch(/Ecodesign/);
    expect(r.points.join(" ")).toMatch(/carbon monoxide/);
    expect(r.links[0].href).toBe("/range/stoves");
  });

  it("steers apartments to electric", () => {
    const r = recommend({ project: "stove", fuel: "wood", home: "apartment", room: "small", timing: "research" });
    expect(r.title).toMatch(/electric fire/);
    expect(r.points.join(" ")).not.toMatch(/carbon monoxide/);
    expect(r.priority).toBe("low");
  });

  it("flags the RGI requirement and room-sealed rules for gas in an airtight home", () => {
    const r = recommend({ project: "stove", fuel: "gas", home: "airtight", room: "large", timing: "quarter" });
    const text = r.points.join(" ");
    expect(text).toMatch(/Registered Gas Installer/);
    expect(text).toMatch(/Part J/);
    expect(text).toMatch(/balanced-flue/);
  });

  it("summarises answers for the team", () => {
    expect(describeAnswers({ project: "service" })).toBe("To begin, what are you hoping to do? Servicing or parts");
  });
});

describe("fulfilment", () => {
  it("offers Click & Collect only, for now", () => {
    expect(enabledFulfilment().map((o) => o.id)).toEqual(["collect"]);
    expect(getFulfilment("delivery")).toBeUndefined();
  });
});

describe("matching stock", () => {
  const P = (slug: string, priceCents: number, text: string) => ({ slug, name: slug, priceCents, tags: productTags(text) });
  const stock = [
    P("teodora", 300000, "Nordica Extraflame Teodora Evo pellet stove, cast iron"),
    P("evonic", 115000, "Evonic E800 Multibox Electric Stove"),
    P("riva2", 125000, "Gazco Riva2 600 Natural Gas Stove Conventional Flue (chimney required)"),
    P("studio1", 125000, "Gazco Studio 1 LPG Gas Fire Balanced flue (no chimney required)"),
    P("tower", 79500, "Stove Tower Clearance Fireplace"),
    P("firepit", 13000, "Phoenix Outdoor Fire Pits"),
  ];

  it("tags products from their descriptions", () => {
    expect(stock[0].tags).toContain("pellet");
    expect(stock[2].tags).toEqual(expect.arrayContaining(["gas", "needs-chimney"]));
    expect(stock[3].tags).toEqual(expect.arrayContaining(["gas", "no-chimney"]));
    expect(stock[5].tags).toContain("outdoor");
  });

  it("recommends gas fires that suit a house without a chimney", () => {
    const m = matchProducts({ project: "stove", fuel: "gas", home: "nochimney", room: "medium", timing: "soon" }, stock);
    expect(m[0].slug).toBe("studio1");
    expect(m.map((p) => p.slug)).not.toContain("riva2");
    expect(m.map((p) => p.slug)).not.toContain("firepit");
  });

  it("only offers electric to apartments and only outdoor for outdoor projects", () => {
    expect(matchProducts({ project: "stove", fuel: "wood", home: "apartment", room: "small", timing: "soon" }, stock).map((p) => p.slug)).toEqual(["evonic"]);
    expect(matchProducts({ project: "outdoor", timing: "soon" }, stock).map((p) => p.slug)).toEqual(["firepit"]);
    expect(matchProducts({ project: "service" }, stock)).toEqual([]);
  });

  it("puts fireplaces first for a fireplace project", () => {
    expect(matchProducts({ project: "fireplace", fuel: "unsure", home: "chimney", room: "medium", timing: "quarter" }, stock)[0].slug).toBe("tower");
  });
});

describe("alternatives", () => {
  it("offers suitable alternatives when nothing matches the chosen fuel", async () => {
    const { suggestProducts, productTags } = await import("@/lib/consultation");
    const stock = [
      { slug: "teodora", name: "t", priceCents: 300000, tags: productTags("pellet stove") },
      { slug: "evonic", name: "e", priceCents: 115000, tags: productTags("Electric Stove") },
    ];
    const r = suggestProducts({ project: "stove", fuel: "wood", home: "chimney", room: "medium", timing: "soon" }, stock);
    expect(r.exact).toBe(false);
    expect(r.items.map((p) => p.slug)).toEqual(["teodora", "evonic"]);
    expect(suggestProducts({ project: "stove", fuel: "electric", home: "chimney", room: "medium", timing: "soon" }, stock)).toMatchObject({ exact: true });
  });
});
