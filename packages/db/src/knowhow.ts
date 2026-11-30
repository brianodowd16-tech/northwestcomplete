// Know-how: the venue's SOPs (read receipts per version, optional quiz), quality audits, and Pro QR codes.
// Rules live in @round/core (quality.ts).
import { gradeQuiz, localDate, parseAuditItems, parseQuiz, QR_PURPOSES, qrCode, qrColourOk, QualityError, qrTarget, scoreAudit, shuffled, SOP_CATEGORIES, STARTER_AUDITS, type AuditAnswer, type QrPurpose, type QuizQ } from "@round/core";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { systemDb, withTenant } from "./index";
import * as t from "./schema";
import type { Staff, Venue } from "./services";

const clean = (v: unknown, n: number) => String(v ?? "").trim().slice(0, n);
const seedOf = (id: string, version: number) => parseInt(id.slice(0, 6), 16) + version;

// ---------------------------------------------------------------- SOPs

/** Creates or edits an SOP. Editing bumps the version, so everyone reads it again. */
export async function saveSop(venue: Venue, input: { id?: string; title: string; category: string; body: string; quiz?: string; mustRead?: boolean }) {
  const title = clean(input.title, 120), body = clean(input.body, 20_000);
  if (!title || !body) throw new QualityError("Add a title and the steps");
  const category = input.category in SOP_CATEGORIES ? input.category : "other";
  const quiz = parseQuiz(input.quiz ?? "");
  return withTenant(venue.tenantId, async (tx) => {
    if (input.id) {
      const [row] = await tx.update(t.sop).set({ title, category, body, quiz, mustRead: input.mustRead ?? true, version: sql`${t.sop.version} + 1`, updatedAt: new Date() }).where(and(eq(t.sop.id, input.id), eq(t.sop.venueId, venue.id))).returning();
      if (!row) throw new QualityError("Not found");
      return row;
    }
    return (await tx.insert(t.sop).values({ tenantId: venue.tenantId, venueId: venue.id, title, category, body, quiz, mustRead: input.mustRead ?? true }).returning())[0];
  });
}

export async function archiveSop(venue: Venue, id: string) {
  await withTenant(venue.tenantId, (tx) => tx.update(t.sop).set({ active: false }).where(and(eq(t.sop.id, id), eq(t.sop.venueId, venue.id))));
}

/** The quiz as a staff member sees it: answers shuffled, the right one not revealed. */
export function quizFor(s: { id: string; version: number; quiz: QuizQ[] }) {
  return shuffled(s.quiz, seedOf(s.id, s.version)).map((q) => ({ q: q.q, options: q.options }));
}

/** Marks the current version read; with a quiz, only a pass (80%) counts. */
export async function readSop(venue: Venue, staff: Staff, id: string, answers: number[] = []) {
  return withTenant(venue.tenantId, async (tx) => {
    const [s] = await tx.select().from(t.sop).where(and(eq(t.sop.id, id), eq(t.sop.venueId, venue.id), eq(t.sop.active, true)));
    if (!s) throw new QualityError("Not found");
    const g = gradeQuiz(shuffled(s.quiz, seedOf(s.id, s.version)), answers);
    if (g.passed) await tx.insert(t.sopRead).values({ sopId: s.id, staffId: staff.id, version: s.version, tenantId: venue.tenantId, score: s.quiz.length ? g.score : null }).onConflictDoNothing();
    return g;
  });
}

/** Every SOP, whether this person has read the current version, and how many of the team have. */
export async function sops(venue: Venue, staffId: string) {
  return withTenant(venue.tenantId, async (tx) => {
    const list = await tx.select().from(t.sop).where(and(eq(t.sop.venueId, venue.id), eq(t.sop.active, true))).orderBy(asc(t.sop.category), asc(t.sop.title));
    const reads = list.length ? await tx.select().from(t.sopRead).where(inArray(t.sopRead.sopId, list.map((s) => s.id))) : [];
    const [team] = await tx.select({ n: sql<number>`count(*)::int` }).from(t.staffUser).where(eq(t.staffUser.venueId, venue.id));
    return list.map((s) => {
      const cur = reads.filter((r) => r.sopId === s.id && r.version === s.version);
      return { ...s, read: cur.some((r) => r.staffId === staffId), readBy: cur.length, team: team.n };
    });
  });
}

/** For onboarding and the matrix: must-read SOPs this person hasn't read (current version). */
export async function sopsLeft(venue: Venue, staffId: string) {
  return (await sops(venue, staffId)).filter((s) => s.mustRead && !s.read).length;
}

// ---------------------------------------------------------------- quality audits

export async function saveAuditTemplate(venue: Venue, name: string, itemsText: string) {
  if (!clean(name, 80)) throw new QualityError("Name the audit, e.g. Bar standards");
  const items = parseAuditItems(itemsText);
  return withTenant(venue.tenantId, async (tx) => (await tx.insert(t.auditTemplate).values({ tenantId: venue.tenantId, venueId: venue.id, name: clean(name, 80), items }).returning())[0]);
}

export async function addStarterAudits(venue: Venue) {
  for (const a of STARTER_AUDITS) await saveAuditTemplate(venue, a.name, a.items);
}

export async function archiveAuditTemplate(venue: Venue, id: string) {
  await withTenant(venue.tenantId, (tx) => tx.update(t.auditTemplate).set({ active: false }).where(and(eq(t.auditTemplate.id, id), eq(t.auditTemplate.venueId, venue.id))));
}

export async function auditTemplates(venue: Venue) {
  return withTenant(venue.tenantId, (tx) => tx.select().from(t.auditTemplate).where(and(eq(t.auditTemplate.venueId, venue.id), eq(t.auditTemplate.active, true))).orderBy(asc(t.auditTemplate.name)));
}

/** Records an audit. Returns the failed items so the caller can raise fix tasks for them. */
export async function runAudit(venue: Venue, staff: Staff, templateId: string, answers: AuditAnswer[], notes: string[] = [], summary = "") {
  return withTenant(venue.tenantId, async (tx) => {
    const [tpl] = await tx.select().from(t.auditTemplate).where(and(eq(t.auditTemplate.id, templateId), eq(t.auditTemplate.venueId, venue.id)));
    if (!tpl) throw new QualityError("Choose an audit");
    const s = scoreAudit(tpl.items, answers);
    const [run] = await tx.insert(t.auditRun).values({ tenantId: venue.tenantId, venueId: venue.id, templateId: tpl.id, staffId: staff.id, answers: tpl.items.map((it, i) => ({ ...it, answer: answers[i], note: clean(notes[i], 200) })), score: s.score, passed: s.passed, notes: clean(summary, 1000) }).returning();
    return { run, ...s, failedItems: s.failed.map((i) => ({ text: tpl.items[i].text, critical: tpl.items[i].critical, note: clean(notes[i], 200) })), templateName: tpl.name };
  });
}

/** Recent audits with each template's trend (latest score and the average of the last five). */
export async function auditHistory(venue: Venue) {
  return withTenant(venue.tenantId, async (tx) => {
    const runs = await tx
      .select({ run: t.auditRun, name: t.auditTemplate.name, by: t.staffUser.name })
      .from(t.auditRun)
      .innerJoin(t.auditTemplate, eq(t.auditTemplate.id, t.auditRun.templateId))
      .leftJoin(t.staffUser, eq(t.staffUser.id, t.auditRun.staffId))
      .where(eq(t.auditRun.venueId, venue.id))
      .orderBy(desc(t.auditRun.createdAt))
      .limit(100);
    const byTpl = new Map<string, number[]>();
    for (const r of runs) byTpl.set(r.run.templateId, [...(byTpl.get(r.run.templateId) ?? []), r.run.score]);
    const trend = [...byTpl].map(([id, scores]) => ({ id, name: runs.find((r) => r.run.templateId === id)!.name, latest: scores[0], avg5: Math.round(scores.slice(0, 5).reduce((a, b) => a + b, 0) / Math.min(5, scores.length)), count: scores.length }));
    return { runs, trend };
  });
}

// ---------------------------------------------------------------- Pro QR wizard

export async function createQr(venue: Venue, input: { purpose: QrPurpose; label: string; link?: string; colour?: string }, appUrl: string) {
  if (!(input.purpose in QR_PURPOSES) || input.purpose === "wifi") throw new QualityError("Choose what the code is for");
  const target = qrTarget(input.purpose, appUrl, venue.slug, input.link);
  const colour = input.colour && qrColourOk(input.colour) ? input.colour : "#111111";
  return withTenant(venue.tenantId, async (tx) => {
    for (let i = 0; i < 5; i++) {
      const [row] = await tx.insert(t.qrLink).values({ tenantId: venue.tenantId, venueId: venue.id, code: qrCode(), label: clean(input.label, 60) || QR_PURPOSES[input.purpose].name, purpose: input.purpose, target, colour }).onConflictDoNothing().returning();
      if (row) return row;
    }
    throw new QualityError("Try again");
  });
}

/** Changes where a printed code goes, without reprinting it. */
export async function retargetQr(venue: Venue, id: string, input: { purpose: QrPurpose; link?: string }, appUrl: string) {
  const target = qrTarget(input.purpose, appUrl, venue.slug, input.link);
  const [row] = await withTenant(venue.tenantId, (tx) => tx.update(t.qrLink).set({ purpose: input.purpose, target }).where(and(eq(t.qrLink.id, id), eq(t.qrLink.venueId, venue.id))).returning());
  if (!row) throw new QualityError("Not found");
  return row;
}

export async function archiveQr(venue: Venue, id: string) {
  await withTenant(venue.tenantId, (tx) => tx.update(t.qrLink).set({ active: false }).where(and(eq(t.qrLink.id, id), eq(t.qrLink.venueId, venue.id))));
}

/** Public: resolves a scan and counts it (per code per day only). */
export async function scanQr(code: string, now = new Date()) {
  if (!/^[a-z2-9]{7}$/.test(code)) return null;
  const [q] = await systemDb().select({ q: t.qrLink, tz: t.venue.timezone }).from(t.qrLink).innerJoin(t.venue, eq(t.venue.id, t.qrLink.venueId)).where(and(eq(t.qrLink.code, code), eq(t.qrLink.active, true)));
  if (!q) return null;
  await systemDb().insert(t.qrScan).values({ qrId: q.q.id, tenantId: q.q.tenantId, date: localDate(now, q.tz), count: 1 }).onConflictDoUpdate({ target: [t.qrScan.qrId, t.qrScan.date], set: { count: sql`${t.qrScan.count} + 1` } });
  return q.q.target;
}

/** The venue's codes with scans in the last 30 days and all time. */
export async function qrCodes(venue: Venue, now = new Date()) {
  const since = localDate(new Date(now.getTime() - 30 * 86_400_000), venue.timezone);
  return withTenant(venue.tenantId, async (tx) => {
    const codes = await tx.select().from(t.qrLink).where(and(eq(t.qrLink.venueId, venue.id), eq(t.qrLink.active, true))).orderBy(desc(t.qrLink.createdAt));
    const scans = codes.length ? await tx.select().from(t.qrScan).where(inArray(t.qrScan.qrId, codes.map((c) => c.id))) : [];
    return codes.map((c) => ({ ...c, scans30: scans.filter((s) => s.qrId === c.id && s.date >= since).reduce((a, s) => a + s.count, 0), scansAll: scans.filter((s) => s.qrId === c.id).reduce((a, s) => a + s.count, 0) }));
  });
}

