// Hotel operations: rooms, stays (front desk), housekeeping tasks and inspection, guest requests,
// lost property, and the live table floor plan. Rules live in @round/core (rooms.ts).
import { autoAssign, checkInWarning, localDate, nightlyOccupancy, LOST_KEEP_DAYS, nextRoomStatus, REQUEST_SLA_MIN, REQUEST_TYPES, roomTask, RoomsError, STAY_NAME_DAYS, tableState, type HkStatus, type PmsStay, type RequestType, type TaskKind } from "@round/core";
import { and, asc, desc, eq, gt, gte, inArray, isNull, lt, lte, ne, or, sql } from "drizzle-orm";
import { systemDb, withTenant } from "./index";
import * as t from "./schema";
import type { Staff, Venue } from "./services";

type Tx = Parameters<Parameters<typeof withTenant>[1]>[0];
const isManager = (s: Staff) => s.role === "admin";
const clean = (v: unknown, n: number) => String(v ?? "").trim().slice(0, n);
const today = (venue: Venue, now = new Date()) => localDate(now, venue.timezone);
const DATE = /^\d{4}-\d{2}-\d{2}$/;

// ---------------------------------------------------------------- rooms

export async function saveRoom(venue: Venue, manager: Staff, input: { id?: string; name: string; area?: string; roomType?: string; credits?: number }) {
  if (!isManager(manager)) throw new RoomsError("Managers set up rooms");
  const name = clean(input.name, 40);
  if (!name) throw new RoomsError("Name the room, e.g. Oak Treehouse or 12");
  const credits = Math.min(40, Math.max(1, Math.round(Number(input.credits) || 10)));
  const v = { name, area: clean(input.area, 40), roomType: clean(input.roomType, 40), credits, updatedAt: new Date() };
  return withTenant(venue.tenantId, async (tx) => {
    if (input.id) return (await tx.update(t.room).set(v).where(and(eq(t.room.id, input.id), eq(t.room.venueId, venue.id))).returning())[0];
    const [row] = await tx.insert(t.room).values({ tenantId: venue.tenantId, venueId: venue.id, ...v }).onConflictDoNothing().returning();
    if (!row) throw new RoomsError("There's already a room with that name");
    return row;
  });
}

export async function archiveRoom(venue: Venue, manager: Staff, id: string) {
  if (!isManager(manager)) throw new RoomsError("Managers set up rooms");
  await withTenant(venue.tenantId, (tx) => tx.update(t.room).set({ active: false }).where(and(eq(t.room.id, id), eq(t.room.venueId, venue.id))));
}

async function roomOf(tx: Tx, venue: Venue, id: string) {
  const [r] = await tx.select().from(t.room).where(and(eq(t.room.id, id), eq(t.room.venueId, venue.id), eq(t.room.active, true)));
  if (!r) throw new RoomsError("Room not found");
  return r;
}

/** Out of order (with a reason) or back in service (as dirty, to be cleaned first). */
export async function setOutOfOrder(venue: Venue, manager: Staff, id: string, on: boolean, reason = "") {
  if (!isManager(manager)) throw new RoomsError("Managers take rooms out of order");
  await withTenant(venue.tenantId, async (tx) => {
    const r = await roomOf(tx, venue, id);
    if (on && !clean(reason, 200)) throw new RoomsError("Say why it's out of order");
    await tx.update(t.room).set({ hkStatus: nextRoomStatus(r.hkStatus, on ? "ooo" : "back"), note: on ? clean(reason, 200) : "", updatedAt: new Date() }).where(eq(t.room.id, r.id));
  });
}

// ---------------------------------------------------------------- stays and front desk

/** Books a room for nights from arrival to departure (the morning they leave). No double-booking. */
export async function addStay(venue: Venue, staff: Staff, input: { roomId: string; guestName: string; arrival: string; departure: string; adults?: number; note?: string }) {
  if (!DATE.test(input.arrival) || !DATE.test(input.departure) || input.departure <= input.arrival) throw new RoomsError("Check the dates: departure is after arrival");
  return withTenant(venue.tenantId, async (tx) => {
    const r = await roomOf(tx, venue, input.roomId);
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${"stay:" + r.id}))`);
    const [clash] = await tx.select().from(t.stay).where(and(eq(t.stay.roomId, r.id), inArray(t.stay.status, ["booked", "in_house"]), lt(t.stay.arrival, input.departure), gt(t.stay.departure, input.arrival)));
    if (clash) throw new RoomsError(`${r.name} is already booked ${clash.arrival} to ${clash.departure}`);
    return (await tx.insert(t.stay).values({ tenantId: venue.tenantId, venueId: venue.id, roomId: r.id, guestName: clean(input.guestName, 80) || "Guest", arrival: input.arrival, departure: input.departure, adults: Math.max(1, Math.min(12, Number(input.adults) || 2)), note: clean(input.note, 300) }).returning())[0];
  });
}

async function stayOf(tx: Tx, venue: Venue, id: string) {
  const [s] = await tx.select().from(t.stay).where(and(eq(t.stay.id, id), eq(t.stay.venueId, venue.id)));
  if (!s) throw new RoomsError("Stay not found");
  if (s.source === "mews") throw new RoomsError("This booking comes from Mews: check in, out or cancel it in Mews and it updates here");
  return s;
}

/** Checks a guest in. Allowed into a room that isn't ready (early arrivals), with a warning back. */
export async function checkIn(venue: Venue, staff: Staff, stayId: string) {
  return withTenant(venue.tenantId, async (tx) => {
    const s = await stayOf(tx, venue, stayId);
    if (s.status !== "booked") throw new RoomsError("Already checked in or closed");
    const r = await roomOf(tx, venue, s.roomId);
    await tx.update(t.stay).set({ status: "in_house", checkedInAt: new Date() }).where(eq(t.stay.id, s.id));
    await tx.update(t.room).set({ occupied: true, updatedAt: new Date() }).where(eq(t.room.id, r.id));
    return { warning: checkInWarning(r.hkStatus) };
  });
}

/** Checks a guest out: the room becomes vacant and dirty, ready for housekeeping. */
export async function checkOut(venue: Venue, staff: Staff, stayId: string) {
  await withTenant(venue.tenantId, async (tx) => {
    const s = await stayOf(tx, venue, stayId);
    if (s.status !== "in_house") throw new RoomsError("They aren't checked in");
    const r = await roomOf(tx, venue, s.roomId);
    await tx.update(t.stay).set({ status: "checked_out", checkedOutAt: new Date() }).where(eq(t.stay.id, s.id));
    await tx.update(t.room).set({ occupied: false, hkStatus: nextRoomStatus(r.hkStatus, "checkout"), updatedAt: new Date() }).where(eq(t.room.id, r.id));
  });
}

export async function cancelStay(venue: Venue, staff: Staff, stayId: string) {
  await withTenant(venue.tenantId, async (tx) => {
    const s = await stayOf(tx, venue, stayId);
    if (s.status !== "booked") throw new RoomsError("Only a booking not yet checked in can be cancelled");
    await tx.update(t.stay).set({ status: "cancelled" }).where(eq(t.stay.id, s.id));
  });
}

/**
 * Brings the hotel's PMS bookings (Mews) into the front desk, idempotent by reservation id. Rooms are
 * matched by name; bookings for rooms Complete doesn't know are skipped and reported. Mews is the record:
 * its check-ins and check-outs set occupancy here (a check-out leaves the room dirty for housekeeping),
 * and a status only moves forward, so a late or repeated sync never undoes anything.
 */
export async function syncStays(venue: Venue, source: "mews", stays: PmsStay[]) {
  const rank = { booked: 0, in_house: 1, checked_out: 2, cancelled: 2 } as const;
  return withTenant(venue.tenantId, async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${"pms:" + venue.id}))`);
    const rooms = await tx.select().from(t.room).where(and(eq(t.room.venueId, venue.id), eq(t.room.active, true)));
    const byName = new Map(rooms.map((r) => [r.name.trim().toLowerCase(), r]));
    const ids = stays.map((x) => x.externalId).slice(0, 2000);
    const have = new Map(ids.length ? (await tx.select().from(t.stay).where(and(eq(t.stay.venueId, venue.id), eq(t.stay.source, source), inArray(t.stay.externalId, ids)))).map((x) => [x.externalId!, x]) : []);
    const unknownRooms = new Set<string>();
    let added = 0, updated = 0;
    const now = new Date();
    const occupy = (roomId: string, on: boolean, checkout = false) => {
      const r = rooms.find((x) => x.id === roomId)!;
      return tx.update(t.room).set({ occupied: on, ...(checkout ? { hkStatus: nextRoomStatus(r.hkStatus, "checkout") } : {}), updatedAt: now }).where(eq(t.room.id, roomId));
    };
    for (const p of stays.slice(0, 2000)) {
      const room = byName.get(p.room.toLowerCase());
      if (!room) { unknownRooms.add(p.room); continue; }
      const cur = have.get(p.externalId);
      if (!cur) {
        if (p.status === "cancelled") continue;
        await tx.insert(t.stay).values({ tenantId: venue.tenantId, venueId: venue.id, roomId: room.id, guestName: p.guestName, arrival: p.arrival, departure: p.departure, adults: p.adults, status: p.status, source, externalId: p.externalId, checkedInAt: p.status !== "booked" ? now : null, checkedOutAt: p.status === "checked_out" ? now : null });
        if (p.status === "in_house") await occupy(room.id, true);
        added++;
        continue;
      }
      if (cur.status === "checked_out" || cur.status === "cancelled") continue;
      const status = rank[p.status] > rank[cur.status] ? p.status : cur.status;
      const moved = room.id !== cur.roomId;
      if (!moved && status === cur.status && p.arrival === cur.arrival && p.departure === cur.departure && p.guestName === cur.guestName && p.adults === cur.adults) continue;
      await tx.update(t.stay).set({ roomId: room.id, guestName: p.guestName, arrival: p.arrival, departure: p.departure, adults: p.adults, status, ...(status === "in_house" && cur.status === "booked" ? { checkedInAt: now } : {}), ...(status === "checked_out" ? { checkedOutAt: now } : {}) }).where(eq(t.stay.id, cur.id));
      if ((cur.status === "in_house" && (moved || status !== "in_house")) || status === "checked_out") await occupy(cur.roomId, false, status === "checked_out");
      if (status === "in_house" && (moved || cur.status === "booked")) await occupy(room.id, true);
      updated++;
    }
    return { added, updated, unknownRooms: [...unknownRooms].sort() };
  });
}

/** Rooms sold for the next few nights (from the PMS and walk-ins), against active rooms. */
export async function occupancyAhead(venue: Venue, nights = 7, from = today(venue)) {
  const end = new Date(Date.parse(from + "T12:00:00Z") + nights * 86_400_000).toISOString().slice(0, 10);
  return withTenant(venue.tenantId, async (tx) => {
    const [stays, rooms] = await Promise.all([
      tx.select({ arrival: t.stay.arrival, departure: t.stay.departure }).from(t.stay).where(and(eq(t.stay.venueId, venue.id), inArray(t.stay.status, ["booked", "in_house"]), lt(t.stay.arrival, end), gt(t.stay.departure, from))),
      tx.select({ id: t.room.id }).from(t.room).where(and(eq(t.room.venueId, venue.id), eq(t.room.active, true))),
    ]);
    return { nights: nightlyOccupancy(stays, from, nights), rooms: rooms.length };
  });
}

/** Today at the front desk: arrivals, departures and who's in house, with each room's status. */
export async function frontDesk(venue: Venue, date = today(venue)) {
  return withTenant(venue.tenantId, async (tx) => {
    const rows = await tx
      .select({ s: t.stay, room: t.room.name, hk: t.room.hkStatus })
      .from(t.stay)
      .innerJoin(t.room, eq(t.room.id, t.stay.roomId))
      .where(and(eq(t.stay.venueId, venue.id), ne(t.stay.status, "cancelled"), lte(t.stay.arrival, date), gte(t.stay.departure, date)))
      .orderBy(asc(t.room.name));
    return {
      arrivals: rows.filter((r) => r.s.arrival === date && r.s.status === "booked"),
      departures: rows.filter((r) => r.s.departure === date && r.s.status === "in_house"),
      inHouse: rows.filter((r) => r.s.status === "in_house"),
      checkedOut: rows.filter((r) => r.s.status === "checked_out" && r.s.departure === date),
    };
  });
}

// ---------------------------------------------------------------- housekeeping

/** Every room with today's facts (arriving, departing, staying over), its task and who has it. */
export async function board(venue: Venue, date = today(venue)) {
  return withTenant(venue.tenantId, async (tx) => {
    const rooms = await tx.select().from(t.room).where(and(eq(t.room.venueId, venue.id), eq(t.room.active, true))).orderBy(asc(t.room.area), asc(t.room.name));
    const stays = await tx.select().from(t.stay).where(and(eq(t.stay.venueId, venue.id), inArray(t.stay.status, ["booked", "in_house", "checked_out"]), lte(t.stay.arrival, date), gte(t.stay.departure, date)));
    const tasks = await tx.select({ k: t.hkTask, who: t.staffUser.name }).from(t.hkTask).leftJoin(t.staffUser, eq(t.staffUser.id, t.hkTask.assignedTo)).where(and(eq(t.hkTask.venueId, venue.id), eq(t.hkTask.date, date)));
    return rooms.map((r) => {
      const mine = stays.filter((s) => s.roomId === r.id);
      const day = { arriving: mine.some((s) => s.arrival === date && s.status === "booked"), departing: mine.some((s) => s.departure === date && s.status !== "booked"), stayingOver: mine.some((s) => s.status === "in_house" && s.arrival < date && s.departure > date) };
      const task = tasks.find((x) => x.k.roomId === r.id) ?? null;
      return { ...r, day, task: task ? { ...task.k, who: task.who } : null, need: roomTask({ id: r.id, name: r.name, area: r.area, credits: r.credits, status: r.hkStatus, occupied: r.occupied }, day) };
    });
  });
}

/**
 * Plans the day: creates each room's task and shares the unassigned ones across the chosen housekeepers
 * (balanced by credits, most urgent first). Safe to run again: existing tasks keep their assignee.
 */
export async function planDay(venue: Venue, manager: Staff, housekeeperIds: string[], date = today(venue)) {
  if (!isManager(manager)) throw new RoomsError("Managers plan housekeeping");
  const rooms = await board(venue, date);
  return withTenant(venue.tenantId, async (tx) => {
    const ids = housekeepers(housekeeperIds);
    const team = ids.length ? await tx.select({ id: t.staffUser.id }).from(t.staffUser).where(and(eq(t.staffUser.venueId, venue.id), inArray(t.staffUser.id, ids))) : [];
    const needed = rooms.filter((r) => r.need && !r.task).map((r) => ({ roomId: r.id, area: r.area, credits: r.need!.credits, priority: r.need!.priority, kind: r.need!.kind }));
    if (!needed.length) return { created: 0 };
    const plan = autoAssign(needed, team.map((x) => x.id));
    for (const x of plan.tasks) await tx.insert(t.hkTask).values({ tenantId: venue.tenantId, venueId: venue.id, roomId: x.roomId, date, kind: x.kind as TaskKind, credits: x.credits, priority: x.priority, assignedTo: x.assignedTo }).onConflictDoNothing();
    return { created: plan.tasks.length, load: plan.load };
  });
}
const housekeepers = (ids: string[]) => [...new Set(ids)].slice(0, 30);

export async function reassign(venue: Venue, manager: Staff, taskId: string, staffId: string) {
  if (!isManager(manager)) throw new RoomsError("Managers reassign rooms");
  await withTenant(venue.tenantId, async (tx) => {
    const [s] = await tx.select().from(t.staffUser).where(and(eq(t.staffUser.id, staffId), eq(t.staffUser.venueId, venue.id)));
    if (!s) throw new RoomsError("Choose someone on the team");
    await tx.update(t.hkTask).set({ assignedTo: s.id }).where(and(eq(t.hkTask.id, taskId), eq(t.hkTask.venueId, venue.id)));
  });
}

/** A housekeeper's rooms for today, most urgent first. */
export async function myRooms(venue: Venue, staff: Staff, date = today(venue)) {
  return (await board(venue, date)).filter((r) => r.task?.assignedTo === staff.id).sort((a, b) => (a.task!.status === "done" ? 1 : 0) - (b.task!.status === "done" ? 1 : 0) || a.task!.priority - b.task!.priority);
}

/** Start, finish, or (supervisors) pass or fail a room. The room's status follows. */
export async function taskAction(venue: Venue, staff: Staff, taskId: string, action: "start" | "finish" | "pass" | "fail", note = "") {
  return withTenant(venue.tenantId, async (tx) => {
    const [k] = await tx.select().from(t.hkTask).where(and(eq(t.hkTask.id, taskId), eq(t.hkTask.venueId, venue.id)));
    if (!k) throw new RoomsError("Task not found");
    if ((action === "pass" || action === "fail") && !isManager(staff)) throw new RoomsError("A supervisor inspects the room");
    if ((action === "start" || action === "finish") && k.assignedTo !== staff.id && !isManager(staff)) throw new RoomsError("That room is with someone else");
    if (action === "fail" && !clean(note, 300)) throw new RoomsError("Say what needs redoing");
    const r = await roomOf(tx, venue, k.roomId);
    const inspectOnly = k.kind === "inspect";
    const status: HkStatus = inspectOnly && (action === "start" || action === "finish") ? r.hkStatus : nextRoomStatus(r.hkStatus, action);
    const taskStatus = action === "start" ? "cleaning" : action === "finish" ? "done" : action === "pass" ? "inspected" : "failed";
    await tx.update(t.room).set({ hkStatus: status, updatedAt: new Date() }).where(eq(t.room.id, r.id));
    await tx.update(t.hkTask).set({ status: action === "fail" ? "todo" : taskStatus, ...(action === "start" ? { startedAt: new Date() } : {}), ...(action === "finish" ? { doneAt: new Date() } : {}), ...(action === "pass" || action === "fail" ? { inspectedBy: staff.id } : {}), note: action === "fail" ? clean(note, 300) : k.note }).where(eq(t.hkTask.id, k.id));
    return { room: r.name, status };
  });
}

// ---------------------------------------------------------------- guest requests

export async function addRequest(venue: Venue, staff: Staff, input: { roomId: string; type: RequestType; note?: string }) {
  if (!(input.type in REQUEST_TYPES)) throw new RoomsError("Choose what they need");
  return withTenant(venue.tenantId, async (tx) => {
    const r = await roomOf(tx, venue, input.roomId);
    const [row] = await tx.insert(t.guestRequest).values({ tenantId: venue.tenantId, venueId: venue.id, roomId: r.id, type: input.type, note: clean(input.note, 300), createdBy: staff.id }).returning();
    return { ...row, room: r.name };
  });
}

export async function completeRequest(venue: Venue, staff: Staff, id: string) {
  const [row] = await withTenant(venue.tenantId, (tx) => tx.update(t.guestRequest).set({ status: "done", doneBy: staff.id, doneAt: new Date() }).where(and(eq(t.guestRequest.id, id), eq(t.guestRequest.venueId, venue.id), eq(t.guestRequest.status, "open"))).returning());
  if (!row) throw new RoomsError("Already done");
}

export async function openRequests(venue: Venue, now = new Date()) {
  const rows = await withTenant(venue.tenantId, (tx) => tx.select({ q: t.guestRequest, room: t.room.name }).from(t.guestRequest).innerJoin(t.room, eq(t.room.id, t.guestRequest.roomId)).where(and(eq(t.guestRequest.venueId, venue.id), eq(t.guestRequest.status, "open"))).orderBy(asc(t.guestRequest.createdAt)));
  return rows.map((r) => ({ ...r.q, room: r.room, minutes: Math.round((now.getTime() - r.q.createdAt.getTime()) / 60_000), late: now.getTime() - r.q.createdAt.getTime() > REQUEST_SLA_MIN * 60_000 }));
}

// ---------------------------------------------------------------- lost property

export async function addLost(venue: Venue, staff: Staff, input: { description: string; foundWhere?: string; roomId?: string | null }) {
  if (!clean(input.description, 200)) throw new RoomsError("Describe what was found");
  return withTenant(venue.tenantId, async (tx) => {
    if (input.roomId) await roomOf(tx, venue, input.roomId);
    return (await tx.insert(t.lostItem).values({ tenantId: venue.tenantId, venueId: venue.id, description: clean(input.description, 200), foundWhere: clean(input.foundWhere, 80), roomId: input.roomId || null, foundBy: staff.id }).returning())[0];
  });
}

export async function closeLost(venue: Venue, staff: Staff, id: string, status: "returned" | "disposed", outcome: string) {
  if (!clean(outcome, 200)) throw new RoomsError(status === "returned" ? "Who was it returned to, and how?" : "How was it disposed of?");
  const [row] = await withTenant(venue.tenantId, (tx) => tx.update(t.lostItem).set({ status, outcome: clean(outcome, 200), closedAt: new Date() }).where(and(eq(t.lostItem.id, id), eq(t.lostItem.venueId, venue.id), eq(t.lostItem.status, "stored"))).returning());
  if (!row) throw new RoomsError("Already closed");
}

export async function lostItems(venue: Venue, now = new Date()) {
  const rows = await withTenant(venue.tenantId, (tx) =>
    tx.select({ l: t.lostItem, room: t.room.name, by: t.staffUser.name }).from(t.lostItem).leftJoin(t.room, eq(t.room.id, t.lostItem.roomId)).leftJoin(t.staffUser, eq(t.staffUser.id, t.lostItem.foundBy)).where(eq(t.lostItem.venueId, venue.id)).orderBy(desc(t.lostItem.createdAt)).limit(100),
  );
  return rows.map((r) => ({ ...r.l, room: r.room, by: r.by, canDispose: r.l.status === "stored" && now.getTime() - r.l.createdAt.getTime() > LOST_KEEP_DAYS * 86_400_000 }));
}

/** Nightly: guest names on stays that ended 90+ days ago are cleared (the stay record is kept). */
export async function pruneStayNames(now = new Date()) {
  const cut = new Date(now.getTime() - STAY_NAME_DAYS * 86_400_000).toISOString().slice(0, 10);
  return (await systemDb().update(t.stay).set({ guestName: "", note: "" }).where(and(lt(t.stay.departure, cut), ne(t.stay.guestName, ""))).returning({ id: t.stay.id })).length;
}

// ---------------------------------------------------------------- live floor plan

/** Every table's state now, from open tabs, the last order on it and its kitchen docket; plus bookings soon. */
export async function floorPlan(venue: Venue, now = new Date()) {
  return withTenant(venue.tenantId, async (tx) => {
    const tables = await tx.select().from(t.venueTable).where(and(eq(t.venueTable.venueId, venue.id), eq(t.venueTable.active, true))).orderBy(asc(t.venueTable.number));
    const tabs = await tx.select({ n: t.tab.tableNumber }).from(t.tab).where(and(eq(t.tab.venueId, venue.id), isNull(t.tab.closedAt)));
    const since = new Date(now.getTime() - 3 * 3_600_000);
    const orders = await tx
      .select({ id: t.orders.id, n: sql<number | null>`coalesce(${t.orders.tableNumber}, (select vt.number from venue_table vt where vt.id = ${t.orders.tableId}))`, at: t.orders.createdAt })
      .from(t.orders)
      .where(and(eq(t.orders.venueId, venue.id), inArray(t.orders.status, ["paid", "open"]), gte(t.orders.createdAt, since), or(sql`${t.orders.tableNumber} is not null`, sql`${t.orders.tableId} is not null`)))
      .orderBy(desc(t.orders.createdAt));
    const dockets = orders.length ? await tx.select({ orderId: t.docket.orderId, status: t.docket.status }).from(t.docket).where(and(inArray(t.docket.orderId, orders.map((o) => o.id)), eq(t.docket.station, "kitchen"))) : [];
    const [soon] = await tx.select({ n: sql<number>`count(*)::int`, covers: sql<number>`coalesce(sum(${t.booking.partySize}),0)::int` }).from(t.booking).where(and(eq(t.booking.venueId, venue.id), eq(t.booking.status, "confirmed"), gte(t.booking.startsAt, now), lt(t.booking.startsAt, new Date(now.getTime() + 2 * 3_600_000))));
    return {
      tables: tables.map((tb) => {
        const last = orders.find((o) => Number(o.n) === tb.number) ?? null;
        const kitchen = last ? (dockets.find((d) => d.orderId === last.id)?.status ?? null) : null;
        return { number: tb.number, state: tableState({ openTab: tabs.some((x) => x.n === tb.number), lastOrderAt: last?.at ?? null, kitchen: kitchen as "new" | "in_progress" | "ready" | "done" | null }, now), since: last?.at ?? null };
      }),
      bookingsSoon: soon,
    };
  });
}
