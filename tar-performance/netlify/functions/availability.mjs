// GET /api/availability?service=<id>
// Bookable days for a service, with full days marked.
import { findService } from '../../lib/catalogue.mjs';
import { bookableDays, bookingStore, bookedCounts, isFull, dayLabel } from '../../lib/schedule.mjs';
import { json } from '../../lib/http.mjs';

export default async req => {
  const service = findService(new URL(req.url).searchParams.get('service'));
  if (!service) return json({ error: 'Unknown service' }, 404);

  const counts = await bookedCounts(await bookingStore(), service.group);
  const days = bookableDays().map(date => ({ date, label: dayLabel(date), full: isFull(counts, service.group, date) }));
  return json({ service: { id: service.id, name: service.name, payNow: service.payNow, kind: service.kind }, days });
};

export const config = { path: '/api/availability' };
