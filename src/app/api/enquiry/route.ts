import { after } from "next/server";
import { onEnquiry } from "@/lib/automation";
import { STORE } from "@/lib/config";
import { upsertLead } from "@/lib/crm";
import { dbConfigured } from "@/lib/db";
import { EnquirySchema, enquiriesEnabled, sendEnquiry } from "@/lib/enquiry";
import { fail, json } from "@/lib/http-utils";
import { clientKey, rateLimit } from "@/lib/ratelimit";

/** Consultation requests and contact messages. Stored as pipeline leads. */
export async function POST(request: Request) {
  if (!rateLimit(`enquiry:${clientKey(request)}`, 5, 60 * 60_000)) return fail(`Too many requests. Please email ${STORE.email} instead.`, 429);
  const parsed = EnquirySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return fail("Please add your name and a valid email address.");
  const e = parsed.data;
  if (e.company) return json({ ok: true });

  if (dbConfigured()) {
    const { lead, created } = await upsertLead({
      name: e.name,
      email: e.email,
      town: e.town,
      source: e.source,
      priority: e.priority,
      consultation: e.consultation,
      message: e.message,
    });
    after(() => onEnquiry(lead, created, e.consultation));
    return json({ ok: true });
  }
  // No database: forward straight to the webhook, as before.
  if (!enquiriesEnabled()) return fail(`Online requests aren't switched on yet. Please email ${STORE.email} and we'll be in touch.`, 503);
  try {
    await sendEnquiry(e);
    return json({ ok: true });
  } catch (err) {
    console.error("[enquiry]", err);
    return fail(`We couldn't send your request. Please email ${STORE.email}.`, 502);
  }
}
