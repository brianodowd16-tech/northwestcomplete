import { runScheduledJobs } from "@/lib/automation";
import { fail, json } from "@/lib/http-utils";

export const maxDuration = 300;

/** Hourly (vercel.json): reminders 2–26h ahead, then follow-ups for finished visits. */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) return fail("Unauthorised", 401);
  return json(await runScheduledJobs());
}
