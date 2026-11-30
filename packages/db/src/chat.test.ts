import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addTeamMember } from "./admin";
import * as C from "./chat";
import { pool, systemDb } from "./index";
import { pruneData } from "./platform";
import * as t from "./schema";
import { seed } from "./seed";
import * as svc from "./services";
import { resetDatabase } from "./setup";
import { staffTodo } from "./todo";

process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? "postgres://round:round@localhost:5432/round_test";
let mj: svc.Venue, drum: svc.Venue, boss: svc.Staff, ciara: svc.Staff, tom: svc.Staff, drumStaff: svc.Staff;
const staff = async (id: string) => (await systemDb().select().from(t.staffUser).where(eq(t.staffUser.id, id)))[0];
const PHOTO = "data:image/jpeg;base64," + Buffer.from("jpg").toString("base64");

beforeAll(async () => {
  await seed(await resetDatabase());
  mj = await svc.venueBySlug("mj-oconnors");
  drum = await svc.venueBySlug("drumhierny");
  [boss] = await systemDb().select().from(t.staffUser).where(eq(t.staffUser.venueId, mj.id)).limit(1);
  [drumStaff] = await systemDb().select().from(t.staffUser).where(eq(t.staffUser.venueId, drum.id)).limit(1);
  ciara = await staff((await addTeamMember(mj, boss, { name: "Ciara Byrne", email: "ciara@x.ie", role: "staff" })).staffId);
  tom = await staff((await addTeamMember(mj, boss, { name: "Tom Hayes", email: "tom@x.ie", role: "staff" })).staffId);
});
afterAll(() => pool().end());
const ch = async (s: svc.Staff, name: string) => (await C.conversations(mj, s)).channels.find((c) => c.name === name)!;

describe("team chat", () => {
  it("gives every venue its channels, hiding Managers from staff", async () => {
    expect((await C.conversations(mj, boss)).channels.map((c) => c.name)).toEqual(["Everyone", "Handover", "Bar", "Kitchen", "Floor", "Managers"]);
    expect((await C.conversations(mj, ciara)).channels.map((c) => c.name)).not.toContain("Managers");
    const mgr = await ch(boss, "Managers");
    await expect(C.messages(mj, ciara, mgr.id)).rejects.toThrow(/not found/);
    await expect(C.messages(drum, drumStaff, mgr.id)).rejects.toThrow(/not found/);
  });

  it("sends with mentions, threads, reactions and photos, and counts unread", async () => {
    const bar = await ch(boss, "Bar");
    const m = await C.send(mj, boss, bar.id, { body: "@Ciara can you change the Guinness keg?" });
    expect((await ch(ciara, "Bar")).mentions).toBe(1);
    expect((await staffTodo(mj, ciara)).map((i) => i.key)).toContain("chat");
    await C.send(mj, ciara, bar.id, { body: "On it", parentId: m.id });
    await C.react(mj, tom, m.id, "👍");
    await C.send(mj, tom, bar.id, { body: "", photo: PHOTO });
    const view = await C.messages(mj, ciara, bar.id);
    expect(view.messages[0]).toMatchObject({ replies: 1, mentionsMe: true, reactions: [{ emoji: "👍", count: 1, mine: false }] });
    expect(view.messages[1].hasPhoto).toBe(true);
    expect((await C.messagePhoto(mj, ciara, view.messages[1].id))?.mime).toBe("image/jpeg");
    expect((await ch(ciara, "Bar")).unread).toBe(0); // reading marks it read
    expect((await C.messages(mj, ciara, bar.id, { parentId: m.id })).messages[0].body).toBe("On it");
  });

  it("keeps direct messages between their members", async () => {
    const dm = await C.openDm(mj, ciara, [tom.id]);
    expect((await C.openDm(mj, tom, [ciara.id])).id).toBe(dm.id);
    await C.send(mj, ciara, dm.id, { body: "Swap Saturday?" });
    expect((await C.conversations(mj, tom)).channels.find((c) => c.id === dm.id)).toMatchObject({ name: "Ciara Byrne", unread: 1 });
    await expect(C.messages(mj, boss, dm.id)).rejects.toThrow(/not found/);
    await expect(C.openDm(mj, ciara, [drumStaff.id])).rejects.toThrow(/team/);
  });

  it("edits, deletes, calls, archives and prunes under the rules", async () => {
    const fl = await ch(boss, "Floor");
    const m = await C.send(mj, ciara, fl.id, { body: "Table 4 needs cleaning" });
    await C.editMessage(mj, ciara, m.id, "Table 5 needs cleaning");
    await expect(C.editMessage(mj, tom, m.id, "x")).rejects.toThrow();
    await expect(C.deleteMessage(mj, tom, m.id)).rejects.toThrow();
    await C.deleteMessage(mj, boss, m.id); // managers can delete any
    const call = await C.startCall(mj, tom, fl.id);
    expect(call.body).toMatch(/^https:\/\/meet\.jit\.si\//);
    await C.setMeetingUrl(mj, "https://teams.microsoft.com/l/meetup-join/abc");
    expect((await C.startCall({ ...mj, meetingUrl: "https://teams.microsoft.com/l/meetup-join/abc" }, tom, fl.id)).body).toContain("teams.microsoft.com");
    await expect(C.createChannel(mj, ciara, { name: "Cellar" })).rejects.toThrow(/Managers/);
    const cellar = await C.createChannel(mj, boss, { name: "#Cellar" });
    await C.archiveChannel(mj, boss, cellar.id);
    expect((await C.conversations(mj, boss)).channels.map((c) => c.name)).not.toContain("Cellar");
    await systemDb().update(t.chatMessage).set({ createdAt: new Date(Date.now() - 400 * 86_400_000) }).where(eq(t.chatMessage.id, m.id));
    expect((await pruneData()).chat).toBe(1);
  });
});
