// Artifact runtime layer: shared reservations (db), owner back office, file downloads.
// Each function degrades to null or throws a coded error, so the page keeps working without it.
import { span } from './pricing.js';

const err = (code) => Object.assign(new Error(code), { code });
const T = (p, ms = 10000) => Promise.race([p, new Promise((_, r) => setTimeout(() => r(err('timeout')), ms))]);
const use = async (name) => {
  if (typeof window === 'undefined' || !window.claude || typeof window.claude.use !== 'function') return null;
  try { return await window.claude.use(name); } catch { return null; }
};
export const active = (h, now = Date.now()) => !!(h && h.date && (h.status === 'confirmed' || (h.until || 0) > now));

export async function connect() {
  const [db, user] = await Promise.all([use('db'), use('user')]);
  if (!db) return null;
  let id = null, owner = false;
  try { id = user ? await user.id() : null; } catch {}
  try { owner = user ? ((await user.isOwner()) ?? false) : false; } catch {}
  const holds = db.collection('holds');
  const sub = (cb) => { try { return holds.onSnapshot((s) => cb(s.docs.map((d) => ({ id: d.id, ...d.data() }))), () => {}); } catch { return () => {}; } };

  return {
    id, owner,
    // dates taken by other people
    watchTaken(cb) {
      return sub((rows) => { const set = new Set(); for (const h of rows) if (h.id !== id && active(h)) span(h.date, h.days).forEach((x) => set.add(x)); cb(set); });
    },
    async mine() {
      if (!id) return null;
      try { const s = await T(holds.doc(id).get()); const h = s.exists ? s.data() : null; return active(h) ? h : null; } catch { return null; }
    },
    async reserve(r) {
      if (!id) throw err('nowrite');
      let snap;
      try { snap = await T(holds.get()); } catch (e) { throw err(e.code === 'timeout' ? 'timeout' : 'nowrite'); }
      const want = span(r.date, r.days), now = Date.now();
      if (snap.docs.some((d) => d.id !== id && active(d.data(), now) && span(d.data().date, d.data().days).some((x) => want.includes(x)))) throw err('taken');
      const doc = { ...r, status: 'held', at: now };
      try { await T(holds.doc(id).set(doc)); } catch (e) { throw err(e.code === 'timeout' ? 'timeout' : 'nowrite'); }
      return doc;
    },
    async release() { if (id) await T(holds.doc(id).delete()); },
    // owner back office
    watchAll(cb) { return owner ? sub(cb) : () => {}; },
    confirm: (vid, h) => T(holds.doc(vid).set({ ...h, status: 'confirmed', until: 0, confirmedAt: Date.now() })),
    releaseFor: (vid) => T(holds.doc(vid).delete()),
  };
}

export const downloads = () => use('downloads');
