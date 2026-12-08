import "server-only";
import { endFor, getAppointmentType, isBookable, type Busy } from "./booking";
import { getDb, type Query } from "./db";
import { advance, isStage, scoreLead, type StageId } from "./pipeline";

/* ---------- types ---------- */

export type Lead = {
  id: string;
  email: string;
  name: string;
  phone: string;
  town: string;
  stage: StageId;
  score: number;
  priority: "high" | "normal" | "low";
  source: string;
  project: string;
  consultation: string;
  message: string;
  valueCents: number;
  createdAt: string;
  updatedAt: string;
};

export type BookingStatus = "confirmed" | "cancelled" | "completed" | "no_show";

export type Booking = {
  id: string;
  leadId: string;
  type: string;
  startsAt: string;
  endsAt: string;
  status: BookingStatus;
  name: string;
  email: string;
  phone: string;
  address: string;
  notes: string;
  reminderSentAt: string | null;
  createdAt: string;
};

export type LeadEvent = { id: number; at: string; kind: string; detail: string; actor: string };

const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : v == null ? null : new Date(String(v)).toISOString());

type Row = Record<string, unknown>;

function toLead(r: Row): Lead {
  return {
    id: String(r.id),
    email: String(r.email),
    name: String(r.name),
    phone: String(r.phone),
    town: String(r.town),
    stage: (isStage(String(r.stage)) ? r.stage : "new") as StageId,
    score: Number(r.score),
    priority: r.priority as Lead["priority"],
    source: String(r.source),
    project: String(r.project),
    consultation: String(r.consultation),
    message: String(r.message),
    valueCents: Number(r.value_cents),
    createdAt: iso(r.created_at)!,
    updatedAt: iso(r.updated_at)!,
  };
}

function toBooking(r: Row): Booking {
  return {
    id: String(r.id),
    leadId: String(r.lead_id),
    type: String(r.type),
    startsAt: iso(r.starts_at)!,
    endsAt: iso(r.ends_at)!,
    status: r.status as BookingStatus,
    name: String(r.name),
    email: String(r.email),
    phone: String(r.phone),
    address: String(r.address),
    notes: String(r.notes),
    reminderSentAt: iso(r.reminder_sent_at),
    createdAt: iso(r.created_at)!,
  };
}

/* ---------- leads ---------- */

export type LeadInput = {
  name: string;
  email: string;
  phone?: string;
  town?: string;
  source: string;
  priority?: Lead["priority"];
  project?: string;
  consultation?: string;
  message?: string;
};

/** Creates the lead, or updates the existing one with the same email. */
export async function upsertLead(input: LeadInput): Promise<{ lead: Lead; created: boolean }> {
  const db = await getDb();
  const rows = await db.query<Row>(
    `insert into leads (email, name, phone, town, source, priority, project, consultation, message, score)
     values (lower($1), $2, $3, $4, $5, $6, $7, $8, $9, $10)
     on conflict (email) do update set
       name = excluded.name,
       phone = coalesce(nullif(excluded.phone, ''), leads.phone),
       town = coalesce(nullif(excluded.town, ''), leads.town),
       project = coalesce(nullif(excluded.project, ''), leads.project),
       consultation = coalesce(nullif(excluded.consultation, ''), leads.consultation),
       message = coalesce(nullif(excluded.message, ''), leads.message),
       priority = case when excluded.priority = 'high' then 'high' else leads.priority end,
       updated_at = now()
     returning *, (xmax = 0) as inserted`,
    [
      input.email.trim(),
      input.name.trim(),
      input.phone?.trim() ?? "",
      input.town?.trim() ?? "",
      input.source,
      input.priority ?? "normal",
      input.project ?? "",
      input.consultation ?? "",
      input.message ?? "",
      scoreLead({ priority: input.priority, project: input.project }),
    ],
  );
  const created = Boolean(rows[0].inserted);
  const lead = toLead(rows[0]);
  await addEvent(lead.id, created ? "lead.created" : "lead.updated", input.message || input.consultation || `From ${input.source}`);
  return { lead, created };
}

export async function getLead(id: string) {
  const db = await getDb();
  const [row] = await db.query<Row>("select * from leads where id = $1", [id]);
  if (!row) return null;
  const bookings = (await db.query<Row>("select * from bookings where lead_id = $1 order by starts_at desc", [id])).map(toBooking);
  const events = (await db.query<Row>("select * from events where lead_id = $1 order by at desc limit 200", [id])).map((e) => ({
    id: Number(e.id),
    at: iso(e.at)!,
    kind: String(e.kind),
    detail: String(e.detail),
    actor: String(e.actor),
  }));
  return { lead: toLead(row), bookings, events };
}

export async function findLeadByEmail(email: string) {
  const db = await getDb();
  const [row] = await db.query<Row>("select * from leads where email = lower($1)", [email]);
  return row ? toLead(row) : null;
}

export type LeadSummary = Lead & { nextBooking: string | null; lastActivity: string };

export async function listLeads(): Promise<LeadSummary[]> {
  const db = await getDb();
  const rows = await db.query<Row>(
    `select l.*,
       (select min(starts_at) from bookings b where b.lead_id = l.id and b.status = 'confirmed' and b.starts_at > now()) as next_booking,
       coalesce((select max(at) from events e where e.lead_id = l.id), l.updated_at) as last_activity
     from leads l
     order by l.updated_at desc
     limit 1000`,
  );
  return rows.map((r) => ({ ...toLead(r), nextBooking: iso(r.next_booking), lastActivity: iso(r.last_activity)! }));
}

export async function addEvent(leadId: string, kind: string, detail = "", actor = "system", q?: Query) {
  const query = q ?? (await getDb()).query;
  await query("insert into events (lead_id, kind, detail, actor) values ($1, $2, $3, $4)", [leadId, kind, detail.slice(0, 4000), actor]);
}

/** Staff edits: any stage, value, or both. */
export async function updateLead(id: string, patch: { stage?: StageId; valueCents?: number }, actor = "staff") {
  const db = await getDb();
  const [before] = await db.query<Row>("select stage, value_cents from leads where id = $1", [id]);
  if (!before) return null;
  const rows = await db.query<Row>(
    `update leads set stage = coalesce($2, stage), value_cents = coalesce($3, value_cents), updated_at = now() where id = $1 returning *`,
    [id, patch.stage ?? null, patch.valueCents ?? null],
  );
  if (patch.stage && patch.stage !== before.stage) await addEvent(id, "stage.changed", `${before.stage} → ${patch.stage}`, actor);
  if (patch.valueCents !== undefined && patch.valueCents !== Number(before.value_cents)) {
    await addEvent(id, "value.changed", `€${(patch.valueCents / 100).toFixed(2)}`, actor);
  }
  return toLead(rows[0]);
}

/** Automatic, forward-only stage moves (booking made, visit done, paid). */
export async function progressLead(id: string, to: StageId, reason: string, extra: { valueCents?: number; score?: number } = {}) {
  const db = await getDb();
  const [row] = await db.query<Row>("select stage, value_cents, score from leads where id = $1", [id]);
  if (!row) return;
  const next = advance(row.stage as StageId, to);
  await db.query(
    "update leads set stage = $2, value_cents = greatest(value_cents, $3), score = greatest(score, $4), updated_at = now() where id = $1",
    [id, next, extra.valueCents ?? 0, extra.score ?? 0],
  );
  if (next !== row.stage) await addEvent(id, "stage.changed", `${row.stage} → ${next} (${reason})`);
}

/* ---------- bookings ---------- */

export class SlotUnavailable extends Error {
  constructor() {
    super("That time has just been taken. Please choose another.");
  }
}

export async function busyBetween(from: Date, to: Date, excludeId?: string): Promise<Busy[]> {
  const db = await getDb();
  const rows = await db.query<Row>(
    `select type, starts_at, ends_at from bookings
     where status = 'confirmed' and starts_at < $2 and ends_at > $1 and ($3::uuid is null or id <> $3::uuid)`,
    [from.toISOString(), to.toISOString(), excludeId ?? null],
  );
  return rows.map((r) => ({ type: String(r.type), startsAt: iso(r.starts_at)!, endsAt: iso(r.ends_at)! }));
}

async function busyInTx(q: Query, startsAt: string, endsAt: string, excludeId?: string): Promise<Busy[]> {
  const rows = await q<Row>(
    `select type, starts_at, ends_at from bookings
     where status = 'confirmed' and starts_at < $2 and ends_at > $1 and ($3::uuid is null or id <> $3::uuid)`,
    [startsAt, endsAt, excludeId ?? null],
  );
  return rows.map((r) => ({ type: String(r.type), startsAt: iso(r.starts_at)!, endsAt: iso(r.ends_at)! }));
}

export type BookingInput = {
  type: string;
  startsAt: string;
  name: string;
  email: string;
  phone?: string;
  address?: string;
  notes?: string;
};

/**
 * Books a slot. Availability is recomputed inside a transaction holding a
 * per-type lock, so two people can't take the last place at the same time.
 */
export async function createBooking(leadId: string, b: BookingInput, now = new Date()): Promise<Booking> {
  const type = getAppointmentType(b.type);
  if (!type) throw new SlotUnavailable();
  const startsAt = new Date(b.startsAt).toISOString();
  const endsAt = endFor(type, startsAt);
  const db = await getDb();
  const booking = await db.tx(async (q) => {
    await q("select pg_advisory_xact_lock(hashtext($1))", [`booking:${type.id}`]);
    const busy = await busyInTx(q, startsAt, endsAt);
    if (!isBookable(type, startsAt, busy, now)) throw new SlotUnavailable();
    const [row] = await q<Row>(
      `insert into bookings (lead_id, type, starts_at, ends_at, name, email, phone, address, notes)
       values ($1, $2, $3, $4, $5, lower($6), $7, $8, $9) returning *`,
      [leadId, type.id, startsAt, endsAt, b.name.trim(), b.email.trim(), b.phone?.trim() ?? "", b.address?.trim() ?? "", b.notes?.trim() ?? ""],
    );
    await addEvent(leadId, "booking.created", `${type.name}, ${startsAt}`, "customer", q);
    return toBooking(row);
  });
  const [lead] = await db.query<Row>("select priority, project from leads where id = $1", [leadId]);
  const score = scoreLead({ hasBooking: true, bookingType: type.id, priority: lead?.priority as Lead["priority"], project: String(lead?.project ?? "") });
  await progressLead(leadId, "booked", type.short, { score });
  return booking;
}

export async function getBooking(id: string): Promise<Booking | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const db = await getDb();
  const [row] = await db.query<Row>("select * from bookings where id = $1", [id]);
  return row ? toBooking(row) : null;
}

export async function rescheduleBooking(id: string, startsAt: string, actor = "customer", now = new Date()): Promise<Booking> {
  const db = await getDb();
  const current = await getBooking(id);
  if (!current || current.status !== "confirmed") throw new SlotUnavailable();
  const type = getAppointmentType(current.type)!;
  const start = new Date(startsAt).toISOString();
  const end = endFor(type, start);
  return db.tx(async (q) => {
    await q("select pg_advisory_xact_lock(hashtext($1))", [`booking:${type.id}`]);
    const busy = await busyInTx(q, start, end, id);
    if (!isBookable(type, start, busy, now)) throw new SlotUnavailable();
    const [row] = await q<Row>(
      "update bookings set starts_at = $2, ends_at = $3, reminder_sent_at = null, updated_at = now() where id = $1 returning *",
      [id, start, end],
    );
    await addEvent(current.leadId, "booking.rescheduled", `${current.startsAt} → ${start}`, actor, q);
    return toBooking(row);
  });
}

export async function setBookingStatus(id: string, status: BookingStatus, actor = "customer"): Promise<Booking | null> {
  const db = await getDb();
  const [row] = await db.query<Row>("update bookings set status = $2, updated_at = now() where id = $1 returning *", [id, status]);
  if (!row) return null;
  const b = toBooking(row);
  await addEvent(b.leadId, `booking.${status}`, `${b.type}, ${b.startsAt}`, actor);
  if (status === "completed") await progressLead(b.leadId, "visited", "visit completed");
  return b;
}

export async function listBookings(from: Date, to: Date): Promise<Booking[]> {
  const db = await getDb();
  const rows = await db.query<Row>(
    "select * from bookings where starts_at >= $1 and starts_at < $2 and status <> 'cancelled' order by starts_at",
    [from.toISOString(), to.toISOString()],
  );
  return rows.map(toBooking);
}

/* ---------- automation queries ---------- */

/** Confirmed bookings starting 2–26 hours from now that haven't had a reminder. */
export async function dueReminders(now = new Date()): Promise<Booking[]> {
  const db = await getDb();
  const rows = await db.query<Row>(
    `select * from bookings where status = 'confirmed' and reminder_sent_at is null
     and starts_at between $1 and $2 order by starts_at`,
    [new Date(now.getTime() + 2 * 3600_000).toISOString(), new Date(now.getTime() + 26 * 3600_000).toISOString()],
  );
  return rows.map(toBooking);
}

export async function markReminded(id: string) {
  const db = await getDb();
  await db.query("update bookings set reminder_sent_at = now() where id = $1", [id]);
}

/** Bookings that ended over two hours ago: mark done and return them for a follow-up. */
export async function completePastBookings(now = new Date()): Promise<Booking[]> {
  const db = await getDb();
  const rows = await db.query<Row>(
    `update bookings set status = 'completed', followup_sent_at = now(), updated_at = now()
     where status = 'confirmed' and ends_at < $1 returning *`,
    [new Date(now.getTime() - 2 * 3600_000).toISOString()],
  );
  const done = rows.map(toBooking);
  for (const b of done) {
    await addEvent(b.leadId, "booking.completed", `${b.type}, ${b.startsAt}`);
    await progressLead(b.leadId, "visited", "visit completed");
  }
  return done;
}

/* ---------- reporting ---------- */

export async function pipelineStats(now = new Date()) {
  const db = await getDb();
  const [s] = await db.query<Row>(
    `select
       (select count(*) from leads where created_at > $1) as new_leads_7d,
       (select count(*) from leads where stage = 'new') as uncontacted,
       (select count(*) from bookings where status = 'confirmed' and starts_at > $2) as upcoming,
       (select count(*) from bookings where status = 'confirmed' and starts_at > $2 and starts_at < $3) as next_7d,
       (select coalesce(sum(value_cents), 0) from leads where stage in ('booked', 'visited', 'quoted')) as open_value,
       (select coalesce(sum(value_cents), 0) from leads where stage = 'won' and updated_at > $4) as won_30d,
       (select count(*) from leads where stage = 'won') as won,
       (select count(*) from leads where stage in ('won', 'lost')) as closed`,
    [
      new Date(now.getTime() - 7 * 86400_000).toISOString(),
      now.toISOString(),
      new Date(now.getTime() + 7 * 86400_000).toISOString(),
      new Date(now.getTime() - 30 * 86400_000).toISOString(),
    ],
  );
  const closed = Number(s.closed);
  return {
    newLeads7d: Number(s.new_leads_7d),
    uncontacted: Number(s.uncontacted),
    upcoming: Number(s.upcoming),
    next7d: Number(s.next_7d),
    openValueCents: Number(s.open_value),
    won30dCents: Number(s.won_30d),
    winRate: closed ? Math.round((Number(s.won) / closed) * 100) : null,
  };
}
