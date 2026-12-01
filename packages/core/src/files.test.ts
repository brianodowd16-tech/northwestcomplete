import { describe, expect, it } from "vitest";
import { checkDocTitle, checkFunction, parseUpload, sharedWith } from "./files";

const pdf = "data:application/pdf;base64," + Buffer.from("%PDF-1.7 test").toString("base64");
const d = (h: number) => new Date(Date.UTC(2027, 5, 12, h));

describe("employee files", () => {
  it("accepts PDFs and photos whose bytes match their type", () => {
    expect(parseUpload(pdf, "HACCP cert.final.pdf")).toMatchObject({ mime: "application/pdf", fileName: "HACCP cert.final.pdf" });
    expect(() => parseUpload("data:application/pdf;base64," + Buffer.from("MZ evil").toString("base64"), "x.pdf")).toThrow(/isn't what/);
    expect(() => parseUpload("data:application/msword;base64,AAAA", "x.doc")).toThrow(/PDF/);
    expect(() => parseUpload("data:application/pdf;base64," + Buffer.alloc(6 * 1024 * 1024).toString("base64"), "big.pdf")).toThrow(/5 MB/);
  });
  it("refuses ID and permit copies", () => {
    expect(checkDocTitle("First aid certificate")).toBe("First aid certificate");
    expect(() => checkDocTitle("Passport scan")).toThrow(/ID/);
    expect(() => checkDocTitle("PPS number letter")).toThrow();
  });
});

describe("function sheets", () => {
  it("checks the details and shares with staff rostered across it", () => {
    expect(() => checkFunction({ title: "Wedding", kind: "wedding", startsAt: d(14), endsAt: d(12), guests: 120 })).toThrow();
    checkFunction({ title: "Murphy–Kelly wedding", kind: "wedding", startsAt: d(12), endsAt: d(23), guests: 140 });
    const shifts = [
      { staffId: "a", startsAt: d(10), endsAt: d(18), published: true },
      { staffId: "b", startsAt: d(23), endsAt: d(24), published: true }, // starts as it ends: not on it
      { staffId: "c", startsAt: d(16), endsAt: d(23), published: false }, // draft rota: not yet
      { staffId: "d", startsAt: d(20), endsAt: d(26), published: true },
    ];
    expect(sharedWith({ startsAt: d(12), endsAt: d(23), extraStaff: ["e"] }, shifts).sort()).toEqual(["a", "d", "e"]);
  });
});
