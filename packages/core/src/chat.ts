/**
 * Team chat (the Microsoft Teams features a venue needs): channels per area, direct messages, threads,
 * @mentions, reactions, photos and one-tap calls. Staff only; guests never see it.
 */
export class ChatError extends Error {}

/** Every venue starts with these; Managers is visible to managers only. */
export const DEFAULT_CHANNELS: { key: string; name: string; about: string; managersOnly: boolean }[] = [
  { key: "everyone", name: "Everyone", about: "The whole team", managersOnly: false },
  { key: "handover", name: "Handover", about: "What the next shift needs to know", managersOnly: false },
  { key: "bar", name: "Bar", about: "Bar team", managersOnly: false },
  { key: "kitchen", name: "Kitchen", about: "Kitchen team", managersOnly: false },
  { key: "floor", name: "Floor", about: "Floor and front of house", managersOnly: false },
  { key: "managers", name: "Managers", about: "Managers only", managersOnly: true },
];

export const REACTIONS = ["👍", "❤️", "😂", "🎉", "✅", "👀"] as const;
export const MAX_MESSAGE = 2000;
/** Your own message can be edited for this long; deleting is always allowed (managers can delete any). */
export const EDIT_MINUTES = 15;
/** Workplace chat is kept for a year, then deleted (GDPR: no longer than needed). */
export const CHAT_RETENTION_DAYS = 365;

export function checkMessage(body: string, hasPhoto = false) {
  const b = body.trim();
  if (!b && !hasPhoto) throw new ChatError("Write a message");
  if (b.length > MAX_MESSAGE) throw new ChatError(`Keep it under ${MAX_MESSAGE} characters`);
  return b;
}

export function checkChannelName(name: string) {
  const n = name.trim().replace(/^#/, "");
  if (n.length < 2 || n.length > 40) throw new ChatError("Name it in 2 to 40 characters");
  return n;
}

/** The same key for the same people, so opening a chat with someone finds the existing one. */
export function dmKey(staffIds: string[]) {
  const ids = [...new Set(staffIds)].sort();
  if (ids.length < 2) throw new ChatError("Choose someone to message");
  if (ids.length > 10) throw new ChatError("Group chats are up to 10 people");
  return ids.join(":");
}

/**
 * @mentions by first name (or full name when two people share one), plus @here for everyone in the
 * channel. Returns the ids mentioned; unknown names are left as plain text.
 */
export function parseMentions(body: string, team: { id: string; name: string }[]) {
  const ids = new Set<string>();
  const firsts = new Map<string, string[]>();
  for (const s of team) {
    const f = s.name.split(" ")[0].toLowerCase();
    firsts.set(f, [...(firsts.get(f) ?? []), s.id]);
  }
  for (const m of body.matchAll(/@([A-Za-zÀ-ÿ'’-]+(?:\s[A-Za-zÀ-ÿ'’-]+)?)/g)) {
    const words = m[1].toLowerCase();
    const full = team.find((s) => s.name.toLowerCase() === words);
    if (full) { ids.add(full.id); continue; }
    const first = words.split(" ")[0];
    const hits = firsts.get(first);
    if (hits?.length === 1) ids.add(hits[0]);
  }
  return { ids: [...ids], here: /(^|\s)@here\b/i.test(body) };
}

export function canEdit(msg: { authorId: string; createdAt: Date }, staffId: string, now = new Date()) {
  return msg.authorId === staffId && now.getTime() - msg.createdAt.getTime() <= EDIT_MINUTES * 60_000;
}

/** A call link: the venue's own meeting room if set (Teams, Zoom, Meet), else a fresh Jitsi room. */
export function callLink(venueMeetingUrl: string | null | undefined, rand: () => number = Math.random) {
  if (venueMeetingUrl && /^https:\/\/[^\s]+$/i.test(venueMeetingUrl)) return venueMeetingUrl;
  const a = "abcdefghijkmnpqrstuvwxyz23456789";
  return `https://meet.jit.si/complete-${Array.from({ length: 12 }, () => a[Math.floor(rand() * a.length)]).join("")}`;
}
