// Member actions, identified by the signed link token (m):
//   GET  /api/member?m=…                       plan, included services left, bookings
//   POST /api/member/book    { m, service, day }  book an included service (no payment)
//   POST /api/member/cancel  { m }               stop billing; active until the paid month ends
import { findPlan, findService, CAPACITY } from '../../lib/catalogue.mjs';
import { BUSINESS } from '../../lib/business.mjs';
import { getStore, bookableDays, bookedCounts, saveBooking, dayLabel, today } from '../../lib/schedule.mjs';
import { memberIdFromToken, getMember, saveMember, useCredit, inviteUrl } from '../../lib/members.mjs';
import { newOrderId } from '../../lib/mypos.mjs';
import { json, siteUrl } from '../../lib/http.mjs';
import { daysFor } from './availability.mjs';
import { sendEmail } from '../../lib/notify-email.mjs';

function view(m, plan, base) {
  return {
    plan: { id: plan.id, name: plan.name },
    cars: m.cars,
    billing: m.billing,
    recurring: m.recurring,
    referrals: m.referrals || 0,
    invite: m.status === 'active' ? inviteUrl(base, m.id) : null,
    status: m.status,
    name: m.customer?.name || '',
    cardLast4: m.cardLast4,
    renews: m.nextChargeAt.slice(0, 10),
    credits: Object.entries(m.credits).map(([id, left]) => ({ id, name: findService(id)?.name, left, of: m.includes[id] || 0 })),
    bookings: (m.bookings || []).filter(b => b.day >= today()).map(b => ({ ...b, label: dayLabel(b.day) })),
  };
}

export async function book(store, m, serviceId, day) {
  const service = findService(serviceId);
  if (!service) return 'Unknown service.';
  if (!bookableDays().includes(day)) return 'That day can’t be booked.';
  const counts = await bookedCounts(store, service.group);
  if ((counts[day] || 0) >= CAPACITY[service.group]) return 'That day is fully booked. Please pick another.';
  const err = useCredit(m, service.id);
  if (err) return err;

  const id = newOrderId(BUSINESS.orderPrefix, 'MEM', m.id, day.replace(/-/g, ''));
  await saveBooking(store, service, day, {
    id, service: service.name, day, paid: '0.00', kind: 'membership', member: m.id,
    customer: m.customer, createdAt: new Date().toISOString(), mode: m.mode,
  });
  (m.bookings ||= []).push({ id, service: service.name, day });
  await saveMember(store, m);
  return null;
}

export default async (req, context) => {
  const url = new URL(req.url);
  const body = req.method === 'POST' ? await req.json().catch(() => ({})) : {};
  const id = memberIdFromToken(body.m || url.searchParams.get('m'));
  if (!id) return json({ error: 'Membership link not recognised.' }, 404);

  const store = await getStore();
  const m = await getMember(store, id);
  if (!m) return json({ error: 'pending' }, 404); // payment confirmation not processed yet
  const plan = findPlan(m.plan);
  const action = context.params?.action;

  if (req.method === 'GET' && !action) {
    const included = Object.keys(m.credits).map(findService);
    const days = {};
    for (const s of included) days[s.id] = await daysFor(s, store);
    return json({ ...view(m, plan, siteUrl(req)), days });
  }

  if (req.method === 'POST' && action === 'book') {
    const err = await book(store, m, body.service, String(body.day || ''));
    if (err) return json({ error: err }, 422);
    sendEmail({
      subject: `Member booking: ${findService(body.service).name}, ${dayLabel(body.day)}`,
      text: `Member:  ${m.customer?.name} (${plan.name})\nEmail:   ${m.customer?.email}\nPhone:   ${m.customer?.phone}\nService: ${findService(body.service).name}\nDay:     ${dayLabel(body.day)}`,
    }).catch(e => console.error('email failed:', e.message));
    return json(view(m, plan, siteUrl(req)));
  }

  if (req.method === 'POST' && action === 'cancel') {
    if (m.status === 'active' || m.status === 'past_due') {
      m.status = m.status === 'active' ? 'cancelled' : 'ended';
      await saveMember(store, m);
      sendEmail({ subject: `Membership cancelled: ${m.customer?.name}`, text: `${plan.name}, ends ${m.nextChargeAt.slice(0, 10)}.` })
        .catch(e => console.error('email failed:', e.message));
    }
    return json(view(m, plan, siteUrl(req)));
  }

  return json({ error: 'Not found' }, 404);
};

export const config = { path: ['/api/member', '/api/member/:action'] };
