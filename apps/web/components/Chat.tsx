"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { shrink } from "./Fix";
import { toast } from "./Toasts";

type Person = { id: string; name: string; role: string; onShift: boolean; onBreak: boolean };
type Conv = { id: string; kind: "channel" | "dm"; name: string; about: string; managersOnly: boolean; unread: number; mentions: number; memberIds: string[] };
type Msg = { id: string; authorId: string; author: string; body: string; kind: "text" | "call"; hasPhoto: boolean; mine: boolean; mentionsMe: boolean; editable: boolean; editedAt: string | null; deletedAt: string | null; createdAt: string; replies: number; reactions: { emoji: string; count: number; mine: boolean }[] };

const REACTIONS = ["👍", "❤️", "😂", "🎉", "✅", "👀"];
const time = (s: string) => new Date(s).toLocaleTimeString("en-IE", { hour: "2-digit", minute: "2-digit" });
const day = (s: string) => new Date(s).toLocaleDateString("en-IE", { weekday: "short", day: "numeric", month: "short" });

async function api(body?: Record<string, unknown>, query = "") {
  const r = await fetch(`/api/staff/chat${query}`, body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : undefined);
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error ?? "Something went wrong");
  return d;
}

/** Highlights @mentions in a message. */
function Body({ text }: { text: string }) {
  const parts = text.split(/(@[A-Za-zÀ-ÿ'’-]+(?:\s[A-Z][a-zà-ÿ'’-]+)?)/g);
  return <span style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{parts.map((p, i) => (p.startsWith("@") ? <b key={i} style={{ color: "var(--vacc, var(--acc))" }}>{p}</b> : p))}</span>;
}

function Message({ m, onReply, onChanged, inThread }: { m: Msg; onReply?: () => void; onChanged: () => void; inThread?: boolean }) {
  const [picking, setPicking] = useState(false);
  const act = async (b: Record<string, unknown>) => { try { await api(b); onChanged(); } catch (e) { toast((e as Error).message, { kind: "err" }); } };
  if (m.deletedAt) return <div className="muted small" style={{ padding: "4px 0" }}>{m.author}: message deleted</div>;
  return (
    <div className="stack" style={{ gap: 2, padding: "6px 8px", borderRadius: 10, background: m.mentionsMe ? "var(--warn-bg, rgba(199,125,10,.1))" : undefined }}>
      <div className="row" style={{ justifyContent: "flex-start", gap: 8 }}><b className="small">{m.author}</b><span className="muted" style={{ fontSize: 11 }}>{time(m.createdAt)}{m.editedAt ? " · edited" : ""}</span></div>
      {m.kind === "call" ? (
        <div className="row" style={{ justifyContent: "flex-start", gap: 8 }}><span>📞 Started a call</span><a className="btn sm" href={m.body} target="_blank" rel="noopener">Join</a></div>
      ) : <Body text={m.body} />}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {m.hasPhoto && <a href={`/api/staff/chat/photo/${m.id}`} target="_blank"><img src={`/api/staff/chat/photo/${m.id}`} alt="" style={{ maxWidth: 240, maxHeight: 240, borderRadius: 8 }} /></a>}
      <div className="row wrap" style={{ justifyContent: "flex-start", gap: 4 }}>
        {m.reactions.map((r) => <button key={r.emoji} className={`btn sm ${r.mine ? "" : "ghost"}`} style={{ padding: "1px 8px" }} onClick={() => act({ action: "react", id: m.id, emoji: r.emoji })}>{r.emoji} {r.count}</button>)}
        {picking ? REACTIONS.map((e) => <button key={e} className="btn sm ghost" style={{ padding: "1px 6px" }} onClick={() => { setPicking(false); act({ action: "react", id: m.id, emoji: e }); }}>{e}</button>) : <button className="btn sm ghost" style={{ padding: "1px 8px" }} aria-label="React" onClick={() => setPicking(true)}>☺︎+</button>}
        {!inThread && onReply && <button className="btn sm ghost" style={{ padding: "1px 8px" }} onClick={onReply}>{m.replies ? `${m.replies} repl${m.replies === 1 ? "y" : "ies"}` : "Reply"}</button>}
        {m.editable && m.kind === "text" && <button className="btn sm ghost" style={{ padding: "1px 8px" }} onClick={() => { const b = prompt("Edit your message", m.body); if (b != null && b.trim() !== m.body) act({ action: "edit", id: m.id, body: b }); }}>Edit</button>}
        {m.mine && <button className="btn sm ghost" style={{ padding: "1px 8px" }} onClick={() => confirm("Delete this message?") && act({ action: "delete", id: m.id })}>Delete</button>}
      </div>
    </div>
  );
}

function Composer({ channelId, parentId, team, onSent, placeholder }: { channelId: string; parentId?: string; team: Person[]; onSent: () => void; placeholder: string }) {
  const [text, setText] = useState("");
  const [photo, setPhoto] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const at = /@([A-Za-zÀ-ÿ]*)$/.exec(text);
  const suggestions = at ? team.filter((p) => p.name.toLowerCase().startsWith(at[1].toLowerCase())).slice(0, 5) : [];
  const send = async () => {
    if (!text.trim() && !photo) return;
    setBusy(true);
    try { await api({ action: "send", c: channelId, parentId, body: text, photo }); setText(""); setPhoto(null); onSent(); } catch (e) { toast((e as Error).message, { kind: "err" }); } finally { setBusy(false); }
  };
  return (
    <div className="stack" style={{ gap: 4 }}>
      {suggestions.length > 0 && <div className="row wrap" style={{ justifyContent: "flex-start", gap: 4 }}>{suggestions.map((p) => <button key={p.id} type="button" className="btn sm ghost" onClick={() => setText(text.replace(/@[A-Za-zÀ-ÿ]*$/, `@${p.name.split(" ")[0]} `))}>@{p.name}</button>)}<button type="button" className="btn sm ghost" onClick={() => setText(text.replace(/@[A-Za-zÀ-ÿ]*$/, "@here "))}>@here</button></div>}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {photo && <div className="row" style={{ justifyContent: "flex-start", gap: 6 }}><img src={photo} alt="" style={{ height: 48, borderRadius: 6 }} /><button className="btn sm ghost" onClick={() => setPhoto(null)}>Remove</button></div>}
      <div className="row" style={{ gap: 6, alignItems: "flex-end" }}>
        <label className="btn ghost sm" style={{ cursor: "pointer" }} aria-label="Add a photo">📷<input type="file" accept="image/*" hidden onChange={async (e) => { const f = e.target.files?.[0]; if (f) try { setPhoto(await shrink(f)); } catch (err) { toast((err as Error).message, { kind: "err" }); } }} /></label>
        <textarea rows={1} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); } }} placeholder={placeholder} maxLength={2000} style={{ flex: 1, minHeight: 40, resize: "vertical" }} />
        <button className="btn sm" disabled={busy || (!text.trim() && !photo)} onClick={send}>Send</button>
      </div>
    </div>
  );
}

/** Teams-style chat for the venue's staff: channels and direct messages, threads, @mentions, reactions, photos and calls. */
export function ChatApp({ me, manager }: { me: string; manager: boolean }) {
  const [data, setData] = useState<{ channels: Conv[]; team: Person[] } | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [view, setView] = useState<{ channel: Conv; messages: Msg[] } | null>(null);
  const [thread, setThread] = useState<{ parent: Msg; messages: Msg[] } | null>(null);
  const [newChat, setNewChat] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const bottom = useRef<HTMLDivElement>(null);

  const loadList = useCallback(async () => setData(await api(undefined, "")), []);
  const loadView = useCallback(async (c: string) => {
    const v = await api(undefined, `?c=${c}`);
    setView((old) => { if (!old || old.channel.id !== c || old.messages.length !== v.messages.length) setTimeout(() => bottom.current?.scrollIntoView({ block: "end" }), 50); return v; });
  }, []);
  const loadThread = useCallback(async (c: string, parent: Msg) => setThread({ parent, messages: (await api(undefined, `?c=${c}&thread=${parent.id}`)).messages }), []);

  useEffect(() => { loadList().catch(() => {}); }, [loadList]);
  useEffect(() => { if (!open && data?.channels.length && window.innerWidth > 760) setOpen(data.channels[0].id); }, [data, open]);
  useEffect(() => { if (open) { setThread(null); loadView(open).then(loadList).catch((e) => toast(e.message, { kind: "err" })); } }, [open, loadView, loadList]);
  // Live: check every 4 seconds while the screen is visible.
  useEffect(() => {
    const t = setInterval(() => { if (document.visibilityState !== "visible") return; loadList().catch(() => {}); if (open) loadView(open).catch(() => {}); if (open && thread) loadThread(open, thread.parent).catch(() => {}); }, 4000);
    return () => clearInterval(t);
  }, [open, thread, loadList, loadView, loadThread]);

  if (!data) return <div className="muted">Loading chat…</div>;
  const channels = data.channels.filter((c) => c.kind === "channel"), dms = data.channels.filter((c) => c.kind === "dm");
  const others = data.team.filter((p) => p.id !== me);
  const dot = (p?: Person) => (p?.onShift ? <span title={p.onBreak ? "On a break" : "On shift"} style={{ display: "inline-block", width: 8, height: 8, borderRadius: 9, background: p.onBreak ? "var(--warn)" : "var(--ok)", marginRight: 6 }} /> : null);
  const Row = ({ c }: { c: Conv }) => (
    <button onClick={() => setOpen(c.id)} className="row" style={{ width: "100%", padding: "8px 10px", border: 0, borderRadius: 8, background: open === c.id ? "var(--sunk)" : "transparent", cursor: "pointer", textAlign: "left", fontWeight: c.unread ? 700 : 400 }}>
      <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{c.kind === "channel" ? `# ${c.name}` : <>{dot(data.team.find((p) => p.id === c.memberIds[0]))}{c.name}</>}{c.managersOnly ? " 🔒" : ""}</span>
      {c.mentions > 0 ? <span className="chip crit">@{c.mentions}</span> : c.unread > 0 ? <span className="chip">{c.unread}</span> : null}
    </button>
  );
  const list = (
    <aside className="stack" style={{ gap: 2, minWidth: 0 }}>
      <span className="label" style={{ padding: "4px 10px" }}>Channels</span>
      {channels.map((c) => <Row key={c.id} c={c} />)}
      {manager && <button className="btn sm ghost" style={{ alignSelf: "flex-start", margin: "2px 10px" }} onClick={async () => { const n = prompt("New channel name, e.g. Cellar or Weddings"); if (n) try { const c = await api({ action: "channel", name: n }); await loadList(); setOpen(c.id); } catch (e) { toast((e as Error).message, { kind: "err" }); } }}>+ Channel</button>}
      <span className="label" style={{ padding: "10px 10px 4px" }}>Chats</span>
      {dms.map((c) => <Row key={c.id} c={c} />)}
      {newChat ? (
        <div className="stack" style={{ gap: 4, padding: "4px 10px" }}>
          {others.map((p) => <label key={p.id} className="toggle small"><input type="checkbox" checked={picked.includes(p.id)} onChange={(e) => setPicked(e.target.checked ? [...picked, p.id] : picked.filter((x) => x !== p.id))} /> {dot(p)}{p.name}</label>)}
          <div className="row" style={{ gap: 4, justifyContent: "flex-start" }}>
            <button className="btn sm" disabled={!picked.length} onClick={async () => { try { const c = await api({ action: "dm", ids: picked }); setNewChat(false); setPicked([]); await loadList(); setOpen(c.id); } catch (e) { toast((e as Error).message, { kind: "err" }); } }}>Start chat</button>
            <button className="btn sm ghost" onClick={() => setNewChat(false)}>Cancel</button>
          </div>
        </div>
      ) : <button className="btn sm ghost" style={{ alignSelf: "flex-start", margin: "2px 10px" }} onClick={() => setNewChat(true)}>+ New chat</button>}
      <span className="label" style={{ padding: "10px 10px 4px" }}>On shift now</span>
      <span className="small" style={{ padding: "0 10px" }}>{data.team.filter((p) => p.onShift).map((p) => <span key={p.id} style={{ marginRight: 10, whiteSpace: "nowrap" }}>{dot(p)}{p.name.split(" ")[0]}</span>)}{!data.team.some((p) => p.onShift) && <span className="muted">Nobody clocked in</span>}</span>
    </aside>
  );
  const convo = view && open && view.channel.id === open && (
    <section className="stack" style={{ gap: 8, minWidth: 0 }}>
      <div className="row" style={{ gap: 8 }}>
        <div style={{ minWidth: 0 }}>
          <button className="btn sm ghost chat-back" onClick={() => setOpen(null)}>‹</button>{" "}
          <b>{view.channel.kind === "channel" ? `# ${view.channel.name}` : data.channels.find((c) => c.id === open)?.name}</b>
          {view.channel.about && <span className="muted small"> · {view.channel.about}</span>}
        </div>
        <span className="row" style={{ gap: 4 }}>
          <button className="btn sm ghost" onClick={async () => { try { toast((await api({ action: "call", c: open })).message, { kind: "ok" }); loadView(open); } catch (e) { toast((e as Error).message, { kind: "err" }); } }}>📞 Call</button>
          {manager && view.channel.kind === "channel" && <button className="btn sm ghost" onClick={async () => { if (confirm("Archive this channel? Its messages stay until they're a year old.")) { await api({ action: "archive", c: open }).catch((e) => toast(e.message, { kind: "err" })); setOpen(null); loadList(); } }}>Archive</button>}
        </span>
      </div>
      <div className="stack" style={{ gap: 2, maxHeight: "58vh", overflowY: "auto", border: "1px solid var(--line)", borderRadius: 12, padding: 6 }}>
        {view.messages.length === 0 && <div className="empty">No messages yet. Say hello 👋</div>}
        {view.messages.map((m, i) => (
          <div key={m.id}>
            {(i === 0 || day(view.messages[i - 1].createdAt) !== day(m.createdAt)) && <div className="muted" style={{ fontSize: 11, textAlign: "center", margin: "6px 0" }}>{day(m.createdAt)}</div>}
            <Message m={m} onChanged={() => loadView(open)} onReply={() => loadThread(open, m)} />
            {thread?.parent.id === m.id && (
              <div className="stack" style={{ gap: 4, marginLeft: 18, paddingLeft: 10, borderLeft: "3px solid var(--line)" }}>
                {thread.messages.map((r) => <Message key={r.id} m={r} inThread onChanged={() => loadThread(open, m)} />)}
                <Composer channelId={open} parentId={m.id} team={data.team} placeholder="Reply in thread" onSent={() => { loadThread(open, m); loadView(open); }} />
                <button className="btn sm ghost" style={{ alignSelf: "flex-start" }} onClick={() => setThread(null)}>Close thread</button>
              </div>
            )}
          </div>
        ))}
        <div ref={bottom} />
      </div>
      <Composer channelId={open} team={data.team} placeholder={`Message ${view.channel.kind === "channel" ? `#${view.channel.name}` : data.channels.find((c) => c.id === open)?.name ?? ""} (@ to mention)`} onSent={() => loadView(open)} />
    </section>
  );
  return (
    <div className={`chat ${open ? "chat-open" : ""}`}>
      <style>{`.chat{display:grid;grid-template-columns:220px minmax(0,1fr);gap:16px}.chat-back{display:none}@media(max-width:760px){.chat{grid-template-columns:1fr}.chat-open>aside{display:none}.chat:not(.chat-open)>section{display:none}.chat-back{display:inline-flex}}`}</style>
      {list}
      {convo || <section className="muted" style={{ alignSelf: "center", textAlign: "center" }}>Pick a channel or chat</section>}
    </div>
  );
}
