import assert from "node:assert/strict";
import { test } from "node:test";
import { alternatives, parseLength, QUESTIONS, recommend } from "../src/lib/consult.ts";

test("light use with crew on board recommends Essential", () => {
  assert.equal(recommend({ use: "occasional", priority: "reliability", paint: "good", care: "crew" }).id, "pkg-essential");
});

test("finish-focused owner with dull paint recommends Complete", () => {
  assert.equal(recommend({ use: "occasional", priority: "finish", paint: "dull", care: "crew" }).id, "pkg-complete");
});

test("hands-off owner with heavy use recommends Managed", () => {
  assert.equal(recommend({ use: "intensive", priority: "hands-off", paint: "good", care: "nobody" }).id, "pkg-managed");
});

test("every answer combination gives a package and at least one reason", () => {
  const choices = QUESTIONS.filter((q) => q.kind === "choice");
  const combos = choices.reduce<Record<string, string>[]>(
    (acc, q) => acc.flatMap((a) => (q.kind === "choice" ? q.choices.map((c) => ({ ...a, [q.id]: c.id })) : [a])),
    [{}],
  );
  assert.equal(combos.length, 81);
  for (const a of combos) {
    const r = recommend(a);
    assert.match(r.id, /^pkg-(essential|complete|managed)$/);
    assert.ok(r.reasons.length > 0);
  }
});

test("alternatives and length parsing", () => {
  assert.deepEqual(alternatives("pkg-complete"), ["pkg-essential", "pkg-managed"]);
  assert.deepEqual(alternatives("pkg-essential"), ["pkg-complete"]);
  assert.equal(parseLength("40"), 40);
  assert.equal(parseLength("19"), null);
  assert.equal(parseLength("abc"), null);
});
