import * as C from "@round/db/chat";
import { venueById } from "@round/db/services";
import { currentStaff, errorJson, json } from "@/lib/server";

/** Conversations (no ?c), a conversation's messages (?c=…&after=…), or a thread (?c=…&thread=…). */
export async function GET(req: Request) {
  try {
    const staff = await currentStaff();
    if (!staff) return json({ error: "Sign in" }, 401);
    const venue = await venueById(staff.venueId);
    const q = new URL(req.url).searchParams, c = q.get("c");
    if (!c) return json(await C.conversations(venue, staff));
    const after = q.get("after");
    return json(await C.messages(venue, staff, c, { parentId: q.get("thread"), after: after ? new Date(after) : null }));
  } catch (e) {
    return errorJson(e);
  }
}

export async function POST(req: Request) {
  try {
    const staff = await currentStaff();
    if (!staff) return json({ error: "Sign in" }, 401);
    const venue = await venueById(staff.venueId);
    const b = (await req.json()) as Record<string, unknown>;
    const s = (k: string) => String(b[k] ?? "");
    switch (b.action) {
      case "send":
        return json(await C.send(venue, staff, s("c"), { body: s("body"), parentId: s("parentId") || null, photo: (b.photo as string) || null }));
      case "call":
        await C.startCall(venue, staff, s("c"));
        return json({ message: "Call started: the link is in the chat" });
      case "react":
        await C.react(venue, staff, s("id"), s("emoji"));
        return json({ ok: true });
      case "edit":
        await C.editMessage(venue, staff, s("id"), s("body"));
        return json({ ok: true });
      case "delete":
        await C.deleteMessage(venue, staff, s("id"));
        return json({ ok: true });
      case "dm":
        return json(await C.openDm(venue, staff, (b.ids as string[]) ?? []));
      case "channel":
        return json(await C.createChannel(venue, staff, { name: s("name"), about: s("about"), managersOnly: b.managersOnly === true }));
      case "archive":
        await C.archiveChannel(venue, staff, s("c"));
        return json({ message: "Archived" });
      case "meeting":
        if (staff.role !== "admin") return json({ error: "Managers only" }, 403);
        await C.setMeetingUrl(venue, s("url") || null);
        return json({ message: s("url") ? "Calls now open your meeting room" : "Calls use a fresh Jitsi room" });
    }
    return json({ error: "Unknown action" }, 400);
  } catch (e) {
    return errorJson(e);
  }
}
