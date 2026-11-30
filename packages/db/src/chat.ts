// Team chat: channels, direct messages, threads, mentions, reactions, photos and calls.
// Every call checks the person can see the conversation. Rules live in @round/core (chat.ts).
import { callLink, canEdit, CHAT_RETENTION_DAYS, ChatError, checkChannelName, checkMessage, DEFAULT_CHANNELS, dmKey, parseMentions, parsePhoto, REACTIONS } from "@round/core";
import { and, asc, desc, eq, gt, inArray, isNull, lt, ne, or, sql } from "drizzle-orm";
import { systemDb, withTenant } from "./index";
import * as t from "./schema";
import type { Staff, Venue } from "./services";

type Tx = Parameters<Parameters<typeof withTenant>[1]>[0];
const isManager = (s: Staff) => s.role === "admin";

/** Creates the venue's default channels the first time anyone opens chat. */
export async function ensureChannels(venue: Venue) {
  await withTenant(venue.tenantId, async (tx) => {
    for (const c of DEFAULT_CHANNELS) await tx.insert(t.chatChannel).values({ tenantId: venue.tenantId, venueId: venue.id, kind: "channel", key: c.key, name: c.name, about: c.about, managersOnly: c.managersOnly }).onConflictDoNothing();
  });
}

/** The conversation, if this person may see it: open channels, managers-only for managers, DMs for members. */
async function access(tx: Tx, venue: Venue, staff: Staff, channelId: string) {
  const [c] = await tx.select().from(t.chatChannel).where(and(eq(t.chatChannel.id, channelId), eq(t.chatChannel.venueId, venue.id), eq(t.chatChannel.archived, false)));
  if (!c) throw new ChatError("Conversation not found");
  if (c.kind === "channel" && c.managersOnly && !isManager(staff)) throw new ChatError("Conversation not found");
  if (c.kind === "dm") {
    const [m] = await tx.select().from(t.chatMember).where(and(eq(t.chatMember.channelId, c.id), eq(t.chatMember.staffId, staff.id), eq(t.chatMember.member, true)));
    if (!m) throw new ChatError("Conversation not found");
  }
  return c;
}

/** Channels and chats this person can see, with unread and mention counts, plus who's on shift now. */
export async function conversations(venue: Venue, staff: Staff) {
  await ensureChannels(venue);
  return withTenant(venue.tenantId, async (tx) => {
    const myDms = tx.select({ id: t.chatMember.channelId }).from(t.chatMember).where(and(eq(t.chatMember.staffId, staff.id), eq(t.chatMember.member, true)));
    const list = await tx
      .select()
      .from(t.chatChannel)
      .where(and(eq(t.chatChannel.venueId, venue.id), eq(t.chatChannel.archived, false), or(and(eq(t.chatChannel.kind, "channel"), isManager(staff) ? undefined : eq(t.chatChannel.managersOnly, false)), inArray(t.chatChannel.id, myDms))))
      .orderBy(asc(t.chatChannel.createdAt));
    const ids = list.map((c) => c.id);
    const reads = ids.length ? await tx.select().from(t.chatMember).where(and(inArray(t.chatMember.channelId, ids), eq(t.chatMember.staffId, staff.id))) : [];
    const counts = ids.length
      ? await tx
          .select({ channelId: t.chatMessage.channelId, unread: sql<number>`count(*)::int`, mentions: sql<number>`count(*) filter (where ${t.chatMessage.mentions} ? ${staff.id} or ${t.chatMessage.here})::int`, last: sql<Date>`max(${t.chatMessage.createdAt})` })
          .from(t.chatMessage)
          .leftJoin(t.chatMember, and(eq(t.chatMember.channelId, t.chatMessage.channelId), eq(t.chatMember.staffId, staff.id)))
          .where(and(inArray(t.chatMessage.channelId, ids), ne(t.chatMessage.authorId, staff.id), isNull(t.chatMessage.deletedAt), sql`${t.chatMessage.createdAt} > coalesce(${t.chatMember.lastReadAt}, ${new Date(Date.now() - 14 * 86_400_000)})`))
          .groupBy(t.chatMessage.channelId)
      : [];
    const members = ids.length ? await tx.select({ channelId: t.chatMember.channelId, staffId: t.chatMember.staffId }).from(t.chatMember).where(and(inArray(t.chatMember.channelId, ids), eq(t.chatMember.member, true))) : [];
    const team = await tx.select({ id: t.staffUser.id, name: t.staffUser.name, role: t.staffUser.role }).from(t.staffUser).where(eq(t.staffUser.venueId, venue.id)).orderBy(asc(t.staffUser.name));
    const on = await tx.select({ id: t.staffShift.staffId, brk: t.staffShift.breakStartedAt }).from(t.staffShift).where(and(eq(t.staffShift.venueId, venue.id), isNull(t.staffShift.clockOut)));
    const nameOf = (id: string) => team.find((s) => s.id === id)?.name ?? "";
    return {
      channels: list.map((c) => {
        const n = counts.find((x) => x.channelId === c.id);
        const who = members.filter((m) => m.channelId === c.id && m.staffId !== staff.id).map((m) => m.staffId);
        return { id: c.id, kind: c.kind, name: c.kind === "dm" ? who.map(nameOf).join(", ") || "Just you" : c.name, about: c.about, managersOnly: c.managersOnly, unread: n?.unread ?? 0, mentions: n?.mentions ?? 0, lastAt: n?.last ?? null, read: !!reads.find((r) => r.channelId === c.id), memberIds: who };
      }),
      team: team.map((s) => ({ ...s, onShift: on.some((o) => o.id === s.id), onBreak: on.some((o) => o.id === s.id && !!o.brk) })),
    };
  });
}

/** Opens (or finds) the direct or group chat with these colleagues. */
export async function openDm(venue: Venue, staff: Staff, otherIds: string[]) {
  const key = dmKey([staff.id, ...otherIds]);
  return withTenant(venue.tenantId, async (tx) => {
    const ids = key.split(":");
    const found = await tx.select({ id: t.staffUser.id }).from(t.staffUser).where(and(eq(t.staffUser.venueId, venue.id), inArray(t.staffUser.id, ids)));
    if (found.length !== ids.length) throw new ChatError("Choose people on your team");
    await tx.insert(t.chatChannel).values({ tenantId: venue.tenantId, venueId: venue.id, kind: "dm", dmKey: key }).onConflictDoNothing();
    const [c] = await tx.select().from(t.chatChannel).where(and(eq(t.chatChannel.venueId, venue.id), eq(t.chatChannel.dmKey, key)));
    for (const id of ids) await tx.insert(t.chatMember).values({ channelId: c.id, staffId: id, tenantId: venue.tenantId, member: true, lastReadAt: id === staff.id ? new Date() : new Date(0) }).onConflictDoUpdate({ target: [t.chatMember.channelId, t.chatMember.staffId], set: { member: true } });
    return c;
  });
}

export async function createChannel(venue: Venue, manager: Staff, input: { name: string; about?: string; managersOnly?: boolean }) {
  if (!isManager(manager)) throw new ChatError("Managers add channels");
  const name = checkChannelName(input.name);
  return withTenant(venue.tenantId, async (tx) => (await tx.insert(t.chatChannel).values({ tenantId: venue.tenantId, venueId: venue.id, kind: "channel", key: `c-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${Date.now().toString(36)}`, name, about: String(input.about ?? "").slice(0, 120), managersOnly: !!input.managersOnly }).returning())[0]);
}

export async function archiveChannel(venue: Venue, manager: Staff, id: string) {
  if (!isManager(manager)) throw new ChatError("Managers archive channels");
  await withTenant(venue.tenantId, (tx) => tx.update(t.chatChannel).set({ archived: true }).where(and(eq(t.chatChannel.id, id), eq(t.chatChannel.venueId, venue.id), eq(t.chatChannel.kind, "channel"), sql`${t.chatChannel.key} not in ('everyone','handover')`)));
}

async function team(tx: Tx, venue: Venue) {
  return tx.select({ id: t.staffUser.id, name: t.staffUser.name }).from(t.staffUser).where(eq(t.staffUser.venueId, venue.id));
}

/** Sends a message or a thread reply, with an optional photo (shrunk in the browser). */
export async function send(venue: Venue, staff: Staff, channelId: string, input: { body: string; parentId?: string | null; photo?: string | null }) {
  const p = parsePhoto(input.photo);
  const body = checkMessage(input.body ?? "", !!p);
  return withTenant(venue.tenantId, async (tx) => {
    await access(tx, venue, staff, channelId);
    if (input.parentId) {
      const [parent] = await tx.select().from(t.chatMessage).where(and(eq(t.chatMessage.id, input.parentId), eq(t.chatMessage.channelId, channelId), isNull(t.chatMessage.parentId)));
      if (!parent) throw new ChatError("That thread is gone");
    }
    const m = parseMentions(body, await team(tx, venue));
    const [row] = await tx.insert(t.chatMessage).values({ tenantId: venue.tenantId, venueId: venue.id, channelId, authorId: staff.id, parentId: input.parentId ?? null, body, mentions: m.ids.filter((x) => x !== staff.id), here: m.here, photoMime: p?.mime ?? null, photo: p?.data ?? null }).returning({ id: t.chatMessage.id, createdAt: t.chatMessage.createdAt });
    await markReadTx(tx, venue, staff, channelId);
    return row;
  });
}

/** Posts a call link in the conversation: the venue's meeting room, or a fresh Jitsi room. */
export async function startCall(venue: Venue, staff: Staff, channelId: string) {
  const link = callLink(venue.meetingUrl);
  return withTenant(venue.tenantId, async (tx) => {
    await access(tx, venue, staff, channelId);
    return (await tx.insert(t.chatMessage).values({ tenantId: venue.tenantId, venueId: venue.id, channelId, authorId: staff.id, body: link, kind: "call" }).returning())[0];
  });
}

export async function editMessage(venue: Venue, staff: Staff, id: string, body: string) {
  const b = checkMessage(body);
  return withTenant(venue.tenantId, async (tx) => {
    const [m] = await tx.select().from(t.chatMessage).where(and(eq(t.chatMessage.id, id), eq(t.chatMessage.venueId, venue.id), isNull(t.chatMessage.deletedAt)));
    if (!m || !canEdit(m, staff.id)) throw new ChatError("You can edit your own messages for 15 minutes");
    const mentions = parseMentions(b, await team(tx, venue));
    await tx.update(t.chatMessage).set({ body: b, mentions: mentions.ids.filter((x) => x !== staff.id), here: mentions.here, editedAt: new Date() }).where(eq(t.chatMessage.id, m.id));
  });
}

/** Deletes a message (yours, or any as a manager): the text and photo go, "deleted" stays in place. */
export async function deleteMessage(venue: Venue, staff: Staff, id: string) {
  await withTenant(venue.tenantId, async (tx) => {
    const [m] = await tx.select().from(t.chatMessage).where(and(eq(t.chatMessage.id, id), eq(t.chatMessage.venueId, venue.id)));
    if (!m || (m.authorId !== staff.id && !isManager(staff))) throw new ChatError("You can only delete your own messages");
    await tx.update(t.chatMessage).set({ body: "", photo: null, photoMime: null, mentions: [], deletedAt: new Date() }).where(eq(t.chatMessage.id, m.id));
  });
}

export async function react(venue: Venue, staff: Staff, messageId: string, emoji: string) {
  if (!(REACTIONS as readonly string[]).includes(emoji)) throw new ChatError("Pick a reaction");
  await withTenant(venue.tenantId, async (tx) => {
    const [m] = await tx.select().from(t.chatMessage).where(and(eq(t.chatMessage.id, messageId), eq(t.chatMessage.venueId, venue.id)));
    if (!m) throw new ChatError("Message not found");
    await access(tx, venue, staff, m.channelId);
    const del = await tx.delete(t.chatReaction).where(and(eq(t.chatReaction.messageId, m.id), eq(t.chatReaction.staffId, staff.id), eq(t.chatReaction.emoji, emoji))).returning();
    if (!del.length) await tx.insert(t.chatReaction).values({ messageId: m.id, staffId: staff.id, tenantId: venue.tenantId, emoji });
  });
}

async function markReadTx(tx: Tx, venue: Venue, staff: Staff, channelId: string) {
  await tx.insert(t.chatMember).values({ channelId, staffId: staff.id, tenantId: venue.tenantId, lastReadAt: new Date() }).onConflictDoUpdate({ target: [t.chatMember.channelId, t.chatMember.staffId], set: { lastReadAt: new Date() } });
}

/**
 * A conversation's last 60 messages (or a thread's replies, or only those after a time, for live
 * updates), with authors, reactions and reply counts. Reading marks it read.
 */
export async function messages(venue: Venue, staff: Staff, channelId: string, opts: { parentId?: string | null; after?: Date | null } = {}) {
  return withTenant(venue.tenantId, async (tx) => {
    const c = await access(tx, venue, staff, channelId);
    const rows = await tx
      .select({ m: { id: t.chatMessage.id, authorId: t.chatMessage.authorId, parentId: t.chatMessage.parentId, body: t.chatMessage.body, mentions: t.chatMessage.mentions, here: t.chatMessage.here, kind: t.chatMessage.kind, photoMime: t.chatMessage.photoMime, editedAt: t.chatMessage.editedAt, deletedAt: t.chatMessage.deletedAt, createdAt: t.chatMessage.createdAt }, author: t.staffUser.name })
      .from(t.chatMessage)
      .innerJoin(t.staffUser, eq(t.staffUser.id, t.chatMessage.authorId))
      .where(and(eq(t.chatMessage.channelId, c.id), opts.parentId ? eq(t.chatMessage.parentId, opts.parentId) : isNull(t.chatMessage.parentId), opts.after ? gt(t.chatMessage.createdAt, opts.after) : undefined))
      .orderBy(desc(t.chatMessage.createdAt))
      .limit(60);
    rows.reverse();
    const ids = rows.map((r) => r.m.id);
    const reactions = ids.length ? await tx.select().from(t.chatReaction).where(inArray(t.chatReaction.messageId, ids)) : [];
    const replies = ids.length && !opts.parentId ? await tx.select({ parentId: t.chatMessage.parentId, n: sql<number>`count(*)::int`, last: sql<Date>`max(${t.chatMessage.createdAt})` }).from(t.chatMessage).where(and(inArray(t.chatMessage.parentId, ids), isNull(t.chatMessage.deletedAt))).groupBy(t.chatMessage.parentId) : [];
    await markReadTx(tx, venue, staff, c.id);
    return {
      channel: { id: c.id, kind: c.kind, name: c.name, about: c.about, managersOnly: c.managersOnly },
      messages: rows.map(({ m, author }) => ({
        ...m,
        author,
        mine: m.authorId === staff.id,
        mentionsMe: m.mentions.includes(staff.id) || m.here,
        hasPhoto: !!m.photoMime,
        editable: canEdit(m, staff.id),
        reactions: [...new Set(reactions.filter((r) => r.messageId === m.id).map((r) => r.emoji))].map((e) => ({ emoji: e, count: reactions.filter((r) => r.messageId === m.id && r.emoji === e).length, mine: reactions.some((r) => r.messageId === m.id && r.emoji === e && r.staffId === staff.id) })),
        replies: replies.find((r) => r.parentId === m.id)?.n ?? 0,
      })),
    };
  });
}

export async function messagePhoto(venue: Venue, staff: Staff, messageId: string) {
  return withTenant(venue.tenantId, async (tx) => {
    const [m] = await tx.select().from(t.chatMessage).where(and(eq(t.chatMessage.id, messageId), eq(t.chatMessage.venueId, venue.id), isNull(t.chatMessage.deletedAt)));
    if (!m?.photo || !m.photoMime) return null;
    await access(tx, venue, staff, m.channelId);
    return { mime: m.photoMime, data: m.photo };
  });
}

/** For the To do list: unread messages that mention this person (or @here) in conversations they can see. */
export async function unreadMentions(venue: Venue, staff: Staff) {
  const c = await conversations(venue, staff);
  return c.channels.reduce((s, x) => s + x.mentions, 0) + c.channels.filter((x) => x.kind === "dm").reduce((s, x) => s + (x.mentions ? 0 : x.unread), 0);
}

export async function setMeetingUrl(venue: Venue, url: string | null) {
  if (url && !/^https:\/\/[^\s]+$/i.test(url)) throw new ChatError("Paste a full https:// meeting link");
  await withTenant(venue.tenantId, (tx) => tx.update(t.venue).set({ meetingUrl: url || null }).where(eq(t.venue.id, venue.id)));
}

/** Nightly: chat older than a year is deleted. */
export async function pruneChat(now = new Date()) {
  return (await systemDb().delete(t.chatMessage).where(lt(t.chatMessage.createdAt, new Date(now.getTime() - CHAT_RETENTION_DAYS * 86_400_000))).returning({ id: t.chatMessage.id })).length;
}
