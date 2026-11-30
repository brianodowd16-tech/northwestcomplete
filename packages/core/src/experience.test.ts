import { describe, expect, it } from "vitest";
import { checkCampaign, checkFeedback, checkResolution, complaintSeverity, fromGoogleReview, inSegment, nps, renderCampaign, replyPrompt, reviewStats } from "./experience";
import { gradeQuiz, parseAuditItems, parseQuiz, qrColourOk, qrTarget, scoreAudit, shuffled, wifiPayload } from "./quality";

const now = new Date("2026-11-30T12:00:00Z");

describe("experience", () => {
  it("scores NPS and feedback", () => {
    expect(nps([10, 9, 8, 6, 3])).toBe(0);
    expect(nps([10, 10, 9])).toBe(100);
    expect(nps([])).toBeNull();
    expect(checkFeedback({ rating: 2 }).opensCase).toBe(true);
    expect(checkFeedback({ rating: 4, nps: 9 }).opensCase).toBe(false);
    expect(() => checkFeedback({ rating: 6 })).toThrow();
  });
  it("reads Google reviews and summarises", () => {
    const r = fromGoogleReview({ reviewId: "abc", starRating: "FOUR", comment: "Great pint", reviewer: { displayName: "Seán" }, createTime: "2026-11-20T10:00:00Z" });
    expect(r).toMatchObject({ externalId: "abc", rating: 4, author: "Seán", reply: null });
    const s = reviewStats([{ rating: 4, reply: null, postedAt: r.postedAt }, { rating: 2, reply: "Sorry", postedAt: new Date("2026-01-01") }], now);
    expect(s).toMatchObject({ count: 2, average: 3, last30: 4, unanswered: 1 });
    const p = replyPrompt("MJ's", { rating: 2, text: "Cold food" });
    expect(p).toContain("without excuses");
    expect(p).not.toContain("Seán");
  });
  it("handles complaints", () => {
    expect(complaintSeverity("allergy")).toBe("high");
    expect(complaintSeverity("wait")).toBe("normal");
    expect(() => checkResolution({ resolution: "", gesture: "none", gestureCents: 0 })).toThrow();
    expect(() => checkResolution({ resolution: "Refunded the burger", gesture: "refund", gestureCents: 0 })).toThrow(/amount/);
    checkResolution({ resolution: "Apologised, remade", gesture: "replacement", gestureCents: 0 });
  });
  it("segments guests and checks campaigns", () => {
    const g = { joinedAt: new Date("2026-11-10"), lastVisit: new Date("2026-08-01"), visits90: 1, dateOfBirth: "1990-11-04" };
    expect(inSegment(g, "new", now)).toBe(true);
    expect(inSegment(g, "lapsed", now)).toBe(true);
    expect(inSegment(g, "regulars", now)).toBe(false);
    expect(inSegment(g, "birthday", now)).toBe(true);
    expect(() => checkCampaign({ subject: "Happy hour Friday", body: "Cheap pints" })).toThrow(/Alcohol/);
    checkCampaign({ subject: "Sunday roast is back", body: "Hi {first_name}" });
    const e = renderCampaign({ subject: "Hi {first_name}", body: "See you" }, { name: "Aoife Brennan" }, "MJ's", "https://x/u/t");
    expect(e.subject).toBe("Hi Aoife");
    expect(e.text).toContain("Stop these emails: https://x/u/t");
  });
});

describe("quality", () => {
  it("parses and grades SOP quizzes, shuffling answers", () => {
    const qs = parseQuiz("Fridge max? | 5 °C | 8 °C | 10 °C\nWho checks ID? | Everyone | Managers only");
    expect(qs[0].answer).toBe(0);
    const s = shuffled(qs, 1);
    expect(s[0].options[s[0].answer]).toBe("5 °C");
    expect(gradeQuiz(s, s.map((q) => q.answer)).passed).toBe(true);
    expect(gradeQuiz(s, [s[0].answer, (s[1].answer + 1) % 2]).score).toBe(50);
    expect(() => parseQuiz("Only a question")).toThrow();
  });
  it("scores audits with weights and critical items", () => {
    const items = parseAuditItems("! Fridges cold\n** Glasses clean\nMenus out");
    expect(items.map((i) => [i.weight, i.critical])).toEqual([[1, true], [3, false], [1, false]]);
    expect(scoreAudit(items, ["yes", "yes", "na"])).toMatchObject({ score: 100, passed: true });
    expect(scoreAudit(items, ["yes", "yes", "no"])).toMatchObject({ score: 80, passed: false });
    expect(scoreAudit(items, ["no", "yes", "yes"])).toMatchObject({ passed: false, criticalFailed: [0] });
  });
  it("builds QR targets, Wi-Fi codes and checks colours", () => {
    expect(qrTarget("feedback", "https://complete.pub", "mjo")).toBe("https://complete.pub/v/mjo/feedback");
    expect(() => qrTarget("link", "https://c", "m", "http://insecure")).toThrow();
    expect(wifiPayload("MJ's Guest", "pint;pint")).toBe(String.raw`WIFI:T:WPA;S:MJ's Guest;P:pint\;pint;;`);
    expect(qrColourOk("#1a1a1a")).toBe(true);
    expect(qrColourOk("#ffe066")).toBe(false);
  });
});
