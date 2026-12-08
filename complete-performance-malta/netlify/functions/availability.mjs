// GET /api/availability?service=<id>
// Bookable days for a service, with full days marked.
import { findService } from '../../lib/catalogue.mjs';
import { bookableDays, getStore, bookedCounts, isFull, dayLabel } from '../../lib/schedule.mjs';
import { json } from '../../lib/http.mjs';

export async function daysFor(service, store) {
  const counts = await bookedCounts(store, service.group);
  return bookableDays().map(date => ({ date, label: dayLabel(date), full: isFull(counts, service.group, date) }));
}

export default async req => {
  const service = findService(new URL(req.url).searchParams.get('service'));
  if (!service) return json({ error: 'Unknown service' }, 404);
  const days = await daysFor(service, await getStore());
  return json({ service: { id: service.id, name: service.name, payNow: service.payNow, kind: service.kind }, days });
};

export const config = { path: '/api/availability' };
