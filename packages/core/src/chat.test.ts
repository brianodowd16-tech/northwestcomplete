import { describe, expect, it } from "vitest";
import { callLink, canEdit, checkChannelName, checkMessage, dmKey, parseMentions } from "./chat";

const team = [{ id: "a", name: "Ciara Byrne" }, { id: "b", name: "Tom Hayes" }, { id: "c", name: "Tom Ward" }, { id: "d", name: "Aoife Brennan" }];

describe("chat", () => {
  it("finds mentions by first name, full name when shared, and @here", () => {
    expect(parseMentions("@Ciara can you cover?", team).ids).toEqual(["a"]);
    expect(parseMentions("@Tom help", team).ids).toEqual([]); // two Toms: ambiguous
    expect(parseMentions("@Tom Ward help", team).ids).toEqual(["c"]);
    expect(parseMentions("@here keg's out", team)).toMatchObject({ here: true });
    expect(parseMentions("email me@x.ie", team).ids).toEqual([]);
  });
  it("checks messages, names, DMs, edits and calls", () => {
    expect(() => checkMessage("  ")).toThrow();
    expect(checkMessage("", true)).toBe("");
    expect(checkChannelName("#Cellar")).toBe("Cellar");
    expect(dmKey(["b", "a", "a"])).toBe("a:b");
    expect(() => dmKey(["a"])).toThrow();
    const now = new Date("2026-12-01T12:00:00Z");
    expect(canEdit({ authorId: "a", createdAt: new Date(now.getTime() - 60_000) }, "a", now)).toBe(true);
    expect(canEdit({ authorId: "a", createdAt: new Date(now.getTime() - 60 * 60_000) }, "a", now)).toBe(false);
    expect(callLink("https://teams.microsoft.com/l/meetup-join/x")).toContain("teams.microsoft.com");
    expect(callLink(null)).toMatch(/^https:\/\/meet\.jit\.si\/complete-[a-z2-9]{12}$/);
  });
});
