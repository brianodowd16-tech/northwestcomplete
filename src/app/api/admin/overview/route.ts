import { isAdmin } from "@/lib/admin";
import { listBookings, listLeads, pipelineStats } from "@/lib/crm";
import { fail, json } from "@/lib/http-utils";

export async function GET() {
  if (!(await isAdmin())) return fail("Unauthorised", 401);
  const now = new Date();
  const from = new Date(now.getTime() - 86400_000);
  const to = new Date(now.getTime() + 21 * 86400_000);
  const [stats, leads, bookings] = await Promise.all([pipelineStats(now), listLeads(), listBookings(from, to)]);
  return json({ stats, leads, bookings });
}
