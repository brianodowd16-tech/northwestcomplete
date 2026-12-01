// Employee files (documents, acknowledgements, HR sign-off) and function sheets shared with rostered staff.
// Rules live in @round/core (files.ts).
import { checkDocTitle, checkFunction, COURSES, DOC_CATEGORIES, FilesError, parseUpload, sharedWith, type DocCategory, type FunctionKind, type SignoffKind } from "@round/core";
import { and, asc, desc, eq, gte, inArray, lt, sql } from "drizzle-orm";
import { withTenant } from "./index";
import { latestContract, leaveSummary } from "./people";
import { trainingMatrix } from "./safety";
import { sops } from "./knowhow";
import * as t from "./schema";
import type { Staff, Venue } from "./services";

type Tx = Parameters<Parameters<typeof withTenant>[1]>[0];
const isManager = (s: Staff) => s.role === "admin";
const meta = { id: t.staffDocument.id, staffId: t.staffDocument.staffId, category: t.staffDocument.category, title: t.staffDocument.title, fileName: t.staffDocument.fileName, mime: t.staffDocument.mime, size: t.staffDocument.size, expiresOn: t.staffDocument.expiresOn, needsAck: t.staffDocument.needsAck, ackAt: t.staffDocument.ackAt, uploadedBy: t.staffDocument.uploadedBy, createdAt: t.staffDocument.createdAt };

/** A file is open to its own employee and to managers, within the venue. */
function mayView(viewer: Staff, staffId: string) {
  if (viewer.id !== staffId && !isManager(viewer)) throw new FilesError("Not found");
}

async function staffAt(tx: Tx, venue: Venue, staffId: string) {
  const [s] = await tx.select().from(t.staffUser).where(and(eq(t.staffUser.id, staffId), eq(t.staffUser.venueId, venue.id)));
  if (!s) throw new FilesError("Not found");
  return s;
}

// ---------------------------------------------------------------- documents

/** HR uploads to anyone's file (and may ask for acknowledgement); staff add certificates and sick notes to their own. */
export async function uploadDocument(venue: Venue, by: Staff, input: { staffId: string; category: DocCategory; title: string; dataUrl: string; fileName: string; expiresOn?: string | null; needsAck?: boolean }) {
  mayView(by, input.staffId);
  const cat = DOC_CATEGORIES[input.category];
  if (!cat) throw new FilesError("Choose what kind of document it is");
  if (!isManager(by) && !cat.staffMayUpload) throw new FilesError("HR adds contracts, policies and reviews");
  const title = checkDocTitle(input.title);
  const f = parseUpload(input.dataUrl, input.fileName);
  if (input.expiresOn && !/^\d{4}-\d{2}-\d{2}$/.test(input.expiresOn)) throw new FilesError("Check the expiry date");
  return withTenant(venue.tenantId, async (tx) => {
    await staffAt(tx, venue, input.staffId);
    return (await tx.insert(t.staffDocument).values({ tenantId: venue.tenantId, venueId: venue.id, staffId: input.staffId, category: input.category, title, fileName: f.fileName, mime: f.mime, size: f.size, data: f.data, expiresOn: input.expiresOn || null, needsAck: isManager(by) && !!input.needsAck, uploadedBy: by.id }).returning(meta))[0];
  });
}

export async function documentFile(venue: Venue, viewer: Staff, id: string) {
  const [d] = await withTenant(venue.tenantId, (tx) => tx.select().from(t.staffDocument).where(and(eq(t.staffDocument.id, id), eq(t.staffDocument.venueId, venue.id))));
  if (!d) return null;
  mayView(viewer, d.staffId);
  return d;
}

/** The employee confirms they've read a document HR asked them to (a policy, a new contract). */
export async function acknowledgeDocument(venue: Venue, staff: Staff, id: string) {
  const [d] = await withTenant(venue.tenantId, (tx) => tx.update(t.staffDocument).set({ ackAt: new Date() }).where(and(eq(t.staffDocument.id, id), eq(t.staffDocument.staffId, staff.id), eq(t.staffDocument.needsAck, true), sql`${t.staffDocument.ackAt} is null`)).returning(meta));
  if (!d) throw new FilesError("Nothing to acknowledge");
  return d;
}

/** Managers remove any document; employees only their own uploads that HR hasn't signed off. */
export async function deleteDocument(venue: Venue, by: Staff, id: string) {
  await withTenant(venue.tenantId, async (tx) => {
    const [d] = await tx.select(meta).from(t.staffDocument).where(and(eq(t.staffDocument.id, id), eq(t.staffDocument.venueId, venue.id)));
    if (!d) throw new FilesError("Not found");
    const [signed] = await tx.select().from(t.hrSignoff).where(and(eq(t.hrSignoff.kind, "document"), eq(t.hrSignoff.ref, d.id)));
    if (!isManager(by) && (d.uploadedBy !== by.id || signed)) throw new FilesError("Ask HR to remove it");
    await tx.delete(t.hrSignoff).where(and(eq(t.hrSignoff.kind, "document"), eq(t.hrSignoff.ref, d.id)));
    await tx.delete(t.staffDocument).where(eq(t.staffDocument.id, d.id));
  });
}

// ---------------------------------------------------------------- HR sign-off

/** HR signs off an SOP read (current version), a passed course, or a document on the file. */
export async function signOff(venue: Venue, manager: Staff, input: { staffId: string; kind: SignoffKind; ref: string; note?: string }) {
  if (!isManager(manager)) throw new FilesError("HR signs off");
  return withTenant(venue.tenantId, async (tx) => {
    await staffAt(tx, venue, input.staffId);
    if (input.kind === "sop") {
      const [sopId, version] = input.ref.split("@");
      const [r] = await tx.select().from(t.sopRead).where(and(eq(t.sopRead.sopId, sopId), eq(t.sopRead.staffId, input.staffId), eq(t.sopRead.version, Number(version))));
      if (!r) throw new FilesError("They haven't read this version yet");
    } else if (input.kind === "course") {
      if (!(input.ref in COURSES)) {
        const [r] = await tx.select().from(t.trainingRecord).where(and(eq(t.trainingRecord.id, input.ref), eq(t.trainingRecord.staffId, input.staffId)));
        if (!r) throw new FilesError("Not found");
      } else {
        const [r] = await tx.select().from(t.trainingRecord).where(and(eq(t.trainingRecord.staffId, input.staffId), eq(t.trainingRecord.course, input.ref)));
        if (!r) throw new FilesError("They haven't passed this course yet");
      }
    } else if (input.kind === "document") {
      const [d] = await tx.select(meta).from(t.staffDocument).where(and(eq(t.staffDocument.id, input.ref), eq(t.staffDocument.staffId, input.staffId)));
      if (!d) throw new FilesError("Not found");
      if (d.needsAck && !d.ackAt) throw new FilesError("Wait until they've acknowledged it");
    } else throw new FilesError("Unknown sign-off");
    const [row] = await tx.insert(t.hrSignoff).values({ tenantId: venue.tenantId, venueId: venue.id, staffId: input.staffId, kind: input.kind, ref: input.ref, signedOffBy: manager.id, note: String(input.note ?? "").slice(0, 200) }).onConflictDoNothing().returning();
    if (!row) throw new FilesError("Already signed off");
    return row;
  });
}

/**
 * Everything on one person's file: details, contract, documents, training and SOPs each with HR's
 * sign-off, leave, and the next two weeks of shifts.
 */
export async function employeeFile(venue: Venue, viewer: Staff, staffId: string, now = new Date()) {
  mayView(viewer, staffId);
  const base = await withTenant(venue.tenantId, async (tx) => {
    const s = await staffAt(tx, venue, staffId);
    const [hr] = await tx.select().from(t.staffHr).where(eq(t.staffHr.staffId, s.id));
    const docs = await tx.select(meta).from(t.staffDocument).where(and(eq(t.staffDocument.venueId, venue.id), eq(t.staffDocument.staffId, s.id))).orderBy(desc(t.staffDocument.createdAt));
    const signoffs = await tx.select({ s: t.hrSignoff, by: t.staffUser.name }).from(t.hrSignoff).leftJoin(t.staffUser, eq(t.staffUser.id, t.hrSignoff.signedOffBy)).where(eq(t.hrSignoff.staffId, s.id));
    const reads = await tx.select().from(t.sopRead).where(eq(t.sopRead.staffId, s.id));
    const certs = await tx.select().from(t.trainingRecord).where(and(eq(t.trainingRecord.staffId, s.id), eq(t.trainingRecord.source, "external")));
    const shifts = await tx.select().from(t.rotaShift).where(and(eq(t.rotaShift.staffId, s.id), eq(t.rotaShift.published, true), gte(t.rotaShift.endsAt, now), lt(t.rotaShift.startsAt, new Date(now.getTime() + 14 * 86_400_000)))).orderBy(asc(t.rotaShift.startsAt));
    return { s, hr: hr ?? null, docs, signoffs, reads, certs, shifts };
  });
  const [contract, leave, matrix, sopList] = await Promise.all([latestContract(venue, staffId), leaveSummary(venue, staffId, now), trainingMatrix(venue, now), sops(venue, staffId)]);
  const so = (kind: SignoffKind, ref: string) => { const x = base.signoffs.find((r) => r.s.kind === kind && r.s.ref === ref); return x ? { by: x.by ?? "", at: x.s.createdAt } : null; };
  const mine = matrix.rows.find((r) => r.id === staffId);
  return {
    person: { id: base.s.id, name: base.s.name, email: base.s.email, role: base.s.role, rateCents: base.s.hourlyRateCents, rightToWork: base.hr?.rightToWork ?? null, rtwExpires: base.hr?.rtwExpires ?? null, emergency: base.hr?.emergencyContact ?? null },
    contract: contract ? { id: contract.id, issuedAt: contract.issuedAt, signedAt: contract.signedAt } : null,
    documents: base.docs.map((d) => ({ ...d, categoryName: DOC_CATEGORIES[d.category as DocCategory]?.name ?? d.category, signoff: so("document", d.id) })),
    courses: (Object.keys(COURSES) as (keyof typeof COURSES)[]).map((k) => ({ key: k, name: COURSES[k].name, status: mine?.courses[k].status ?? "missing", passedOn: mine?.courses[k].passedOn ?? null, signoff: so("course", k) })),
    certificates: base.certs.map((c) => ({ id: c.id, name: c.course, passedOn: c.passedOn, expiresOn: c.expiresOn, signoff: so("course", c.id) })),
    sops: sopList.map((x) => ({ id: x.id, title: x.title, version: x.version, read: base.reads.some((r) => r.sopId === x.id && r.version === x.version), ref: `${x.id}@${x.version}`, signoff: so("sop", `${x.id}@${x.version}`) })),
    leave: { holidayHoursEarned: leave.holidayHoursEarned, annualDaysBooked: leave.annualDaysBooked, sickDaysUsed: leave.sickDaysUsed },
    shifts: base.shifts.map((r) => ({ id: r.id, startsAt: r.startsAt, endsAt: r.endsAt, role: r.role })),
  };
}

/** For To do: documents HR asked this person to acknowledge. */
export async function documentsToAcknowledge(venue: Venue, staffId: string) {
  return withTenant(venue.tenantId, async (tx) => (await tx.select({ n: sql<number>`count(*)::int` }).from(t.staffDocument).where(and(eq(t.staffDocument.staffId, staffId), eq(t.staffDocument.needsAck, true), sql`${t.staffDocument.ackAt} is null`)))[0].n);
}

// ---------------------------------------------------------------- function sheets

export interface FunctionInput { id?: string; kind: FunctionKind; title: string; client?: string; startsAt: Date; endsAt: Date; guests: number; location?: string; details?: string; dietary?: string; file?: { dataUrl: string; fileName: string } | null; extraStaff?: string[] }

/** Creates or edits a function sheet. Editing bumps the version, so everyone on it reads it again. */
export async function saveFunction(venue: Venue, manager: Staff, input: FunctionInput) {
  if (!isManager(manager)) throw new FilesError("Managers write function sheets");
  checkFunction(input);
  const f = input.file?.dataUrl ? parseUpload(input.file.dataUrl, input.file.fileName) : null;
  const clean = (v: unknown, n: number) => String(v ?? "").trim().slice(0, n);
  return withTenant(venue.tenantId, async (tx) => {
    const team = new Set((await tx.select({ id: t.staffUser.id }).from(t.staffUser).where(eq(t.staffUser.venueId, venue.id))).map((s) => s.id));
    const extra = (input.extraStaff ?? []).filter((id) => team.has(id));
    const v = { kind: input.kind, title: clean(input.title, 120), client: clean(input.client, 120), startsAt: input.startsAt, endsAt: input.endsAt, guests: input.guests, location: clean(input.location, 120), details: clean(input.details, 20_000), dietary: clean(input.dietary, 4000), extraStaff: extra, updatedAt: new Date(), ...(f ? { fileName: f.fileName, mime: f.mime, data: f.data } : {}) };
    if (input.id) {
      const [row] = await tx.update(t.functionSheet).set({ ...v, version: sql`${t.functionSheet.version} + 1` }).where(and(eq(t.functionSheet.id, input.id), eq(t.functionSheet.venueId, venue.id))).returning({ id: t.functionSheet.id });
      if (!row) throw new FilesError("Not found");
      return row;
    }
    return (await tx.insert(t.functionSheet).values({ tenantId: venue.tenantId, venueId: venue.id, createdBy: manager.id, ...v }).returning({ id: t.functionSheet.id }))[0];
  });
}

export async function cancelFunction(venue: Venue, manager: Staff, id: string) {
  if (!isManager(manager)) throw new FilesError("Managers cancel functions");
  await withTenant(venue.tenantId, (tx) => tx.update(t.functionSheet).set({ cancelled: true, updatedAt: new Date() }).where(and(eq(t.functionSheet.id, id), eq(t.functionSheet.venueId, venue.id))));
}

/** Upcoming (and the last day's) functions this person can see, each with who it's shared with and who has read it. */
export async function functions(venue: Venue, viewer: Staff, now = new Date()) {
  return withTenant(venue.tenantId, async (tx) => {
    const list = await tx
      .select({ id: t.functionSheet.id, kind: t.functionSheet.kind, title: t.functionSheet.title, client: t.functionSheet.client, startsAt: t.functionSheet.startsAt, endsAt: t.functionSheet.endsAt, guests: t.functionSheet.guests, location: t.functionSheet.location, details: t.functionSheet.details, dietary: t.functionSheet.dietary, fileName: t.functionSheet.fileName, extraStaff: t.functionSheet.extraStaff, version: t.functionSheet.version, cancelled: t.functionSheet.cancelled })
      .from(t.functionSheet)
      .where(and(eq(t.functionSheet.venueId, venue.id), gte(t.functionSheet.endsAt, new Date(now.getTime() - 86_400_000))))
      .orderBy(asc(t.functionSheet.startsAt));
    if (!list.length) return [];
    const minStart = new Date(Math.min(...list.map((f) => f.startsAt.getTime()))), maxEnd = new Date(Math.max(...list.map((f) => f.endsAt.getTime())));
    const shifts = await tx.select({ staffId: t.rotaShift.staffId, startsAt: t.rotaShift.startsAt, endsAt: t.rotaShift.endsAt, published: t.rotaShift.published }).from(t.rotaShift).where(and(eq(t.rotaShift.venueId, venue.id), lt(t.rotaShift.startsAt, maxEnd), gte(t.rotaShift.endsAt, minStart)));
    const reads = await tx.select().from(t.functionRead).where(inArray(t.functionRead.functionId, list.map((f) => f.id)));
    const team = await tx.select({ id: t.staffUser.id, name: t.staffUser.name }).from(t.staffUser).where(eq(t.staffUser.venueId, venue.id));
    return list
      .map((f) => {
        const ids = sharedWith(f, shifts);
        const readBy = reads.filter((r) => r.functionId === f.id && r.version === f.version).map((r) => r.staffId);
        return { ...f, sharedWith: ids.map((id) => ({ id, name: team.find((s) => s.id === id)?.name ?? "", read: readBy.includes(id) })), read: readBy.includes(viewer.id), visible: isManager(viewer) || ids.includes(viewer.id) };
      })
      .filter((f) => f.visible);
  });
}

async function visibleFunction(venue: Venue, viewer: Staff, id: string) {
  const f = (await functions(venue, viewer, new Date(0))).find((x) => x.id === id);
  if (!f) throw new FilesError("Not found");
  return f;
}

export async function markFunctionRead(venue: Venue, staff: Staff, id: string) {
  const f = await visibleFunction(venue, staff, id);
  await withTenant(venue.tenantId, (tx) => tx.insert(t.functionRead).values({ functionId: f.id, staffId: staff.id, version: f.version, tenantId: venue.tenantId }).onConflictDoNothing());
}

export async function functionFile(venue: Venue, viewer: Staff, id: string) {
  await visibleFunction(venue, viewer, id);
  const [f] = await withTenant(venue.tenantId, (tx) => tx.select({ fileName: t.functionSheet.fileName, mime: t.functionSheet.mime, data: t.functionSheet.data }).from(t.functionSheet).where(eq(t.functionSheet.id, id)));
  return f?.data ? f : null;
}

/** For To do: function sheets for this person's upcoming shifts that they haven't read (this version). */
export async function functionsToRead(venue: Venue, staff: Staff, now = new Date()) {
  return (await functions(venue, staff, now)).filter((f) => !f.cancelled && !f.read && f.startsAt.getTime() > now.getTime() - 86_400_000 && f.sharedWith.some((s) => s.id === staff.id));
}
