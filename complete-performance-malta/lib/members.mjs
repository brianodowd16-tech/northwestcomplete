// Memberships: plans with included services each month, billed monthly or
// yearly to a stored card. Members can invite friends.
import crypto from 'node:crypto';
import { findPlan, findService, planPrice, CURRENCY, RENEWAL_RETRIES, RENEWAL_RETRY_DAYS, REFERRER_REWARD } from './catalogue.mjs';
import { BUSINESS } from './business.mjs';
import { chargeToken, newOrderId } from './mypos.mjs';

export const newMemberId = () => crypto.randomBytes(6).toString('hex').toUpperCase(); // 12 chars

// ---------- Signed links ----------
//   Membership page: /member/?m=<id>.<sig>     Invite: /?invite=<id>.<sig>
function secret() {
  const s = process.env.MEMBER_SECRET;
  if (s) return s;
  if (process.env.MYPOS_MODE === 'live') throw new Error('MEMBER_SECRET must be set in live mode');
  return 'test-mode-member-secret';
}
const mac = (kind, id) => crypto.createHmac('sha256', secret()).update(`${kind}:${id}`).digest('base64url').slice(0, 22);
const token = kind => id => `${id}.${mac(kind, id)}`;
const fromToken = kind => value => {
  const [id, sig] = String(value || '').split('.');
  if (!id || !sig || !/^[A-F0-9]{12}$/.test(id)) return null;
  const expected = mac(kind, id);
  return sig.length === expected.length && crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected)) ? id : null;
};

export const memberToken = token('member');
export const memberIdFromToken = fromToken('member');
export const inviteToken = token('invite');
export const inviterIdFromToken = fromToken('invite');
export const memberUrl = (base, id) => `${base}/member/?m=${memberToken(id)}`;
export const inviteUrl = (base, id) => `${base}/?invite=${inviteToken(id)}#memberships`;

// ---------- Storage ----------
const key = id => `m/${id}`;
export const getMember = (store, id) => store.get(key(id), { type: 'json' });
export const saveMember = (store, m) => store.setJSON(key(m.id), m);

export async function allMembers(store) {
  const { blobs } = await store.list({ prefix: 'm/' });
  return (await Promise.all(blobs.map(b => store.get(b.key, { type: 'json' })))).filter(Boolean);
}

/** An invite is only honoured from a member in good standing. */
export async function validInviter(store, inviteTok) {
  const id = inviterIdFromToken(inviteTok);
  if (!id) return null;
  const m = await getMember(store, id);
  return m && (m.status === 'active' || m.status === 'cancelled') ? id : null;
}

// ---------- Billing periods ----------
export function addMonths(iso, n) {
  const d = new Date(iso);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + n);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return d.toISOString();
}

export function newMember({ id, plan, options, cardToken, pan, customer, trnref, invitedBy = null, now = new Date() }) {
  const price = planPrice(plan, options);
  const start = now.toISOString();
  return {
    id,
    plan: plan.id,
    cars: options.cars,
    billing: price.interval,       // 'month' | 'year'
    recurring: price.recurring,    // charged each renewal
    includes: price.includes,      // services per month
    status: 'active',              // active | past_due | cancelled | ended
    cardToken,
    cardLast4: pan || '',
    customer,
    invitedBy,
    credits: { ...price.includes },
    creditsResetAt: addMonths(start, 1),
    nextChargeAt: addMonths(start, price.interval === 'year' ? 12 : 1),
    failedAttempts: 0,
    payments: [{ at: start, amount: price.charge, trnref }],
    createdAt: start,
  };
}

/** Thanks the member who sent the invite: adds REFERRER_REWARD to this month. */
export async function rewardInviter(store, inviterId) {
  const m = await getMember(store, inviterId);
  if (!m) return null;
  for (const [id, n] of Object.entries(REFERRER_REWARD)) m.credits[id] = (m.credits[id] || 0) + n;
  m.referrals = (m.referrals || 0) + 1;
  await saveMember(store, m);
  return m;
}

/** Uses one included service. Returns an error message or null. */
export function useCredit(member, serviceId) {
  if (member.status !== 'active' && member.status !== 'cancelled') return 'Membership not active.';
  if (!(member.credits[serviceId] > 0)) return `No ${findService(serviceId)?.name.toLowerCase() || 'credits'} left this month.`;
  member.credits[serviceId] -= 1;
  return null;
}

/**
 * Daily job.
 * - Monthly credit reset (also for annual members between payments).
 * - Charges memberships that are due. Failures are retried every few days,
 *   then the membership is paused (past_due).
 * - Cancelled memberships end when the paid period runs out.
 */
export async function renewDue(store, cfg, { now = new Date(), charge = chargeToken, onEvent = () => {} } = {}) {
  const results = [];
  for (const m of await allMembers(store)) {
    let changed = false;

    if (new Date(m.nextChargeAt) <= now) {
      changed = true;
      if (m.status === 'cancelled') {
        m.status = 'ended';
        m.credits = {};
        delete m.cardToken;
        results.push({ id: m.id, result: 'ended' });
      } else if (m.status === 'active' || m.status === 'past_due') {
        const plan = findPlan(m.plan);
        const r = await charge(cfg, {
          orderId: newOrderId(BUSINESS.orderPrefix, 'REN', m.id, m.nextChargeAt.slice(0, 7).replace('-', '')),
          amount: m.recurring,
          currency: CURRENCY,
          cardToken: m.cardToken,
          item: `${plan.name} membership`,
          note: `${plan.name}, ${m.cars} car${m.cars > 1 ? 's' : ''}, ${m.billing === 'year' ? 'annual' : 'monthly'}`,
        });
        if (r.ok) {
          m.status = 'active';
          m.failedAttempts = 0;
          m.credits = { ...m.includes };
          m.creditsResetAt = addMonths(m.nextChargeAt, 1);
          m.nextChargeAt = addMonths(m.nextChargeAt, m.billing === 'year' ? 12 : 1);
          m.payments.push({ at: now.toISOString(), amount: m.recurring, trnref: r.trnref });
          results.push({ id: m.id, result: 'renewed' });
        } else {
          m.failedAttempts += 1;
          m.status = 'past_due';
          m.nextChargeAt = m.failedAttempts > RENEWAL_RETRIES
            ? '9999-12-31T00:00:00.000Z'
            : new Date(now.getTime() + RENEWAL_RETRY_DAYS * 864e5).toISOString();
          results.push({ id: m.id, result: 'failed', reason: r.message || r.status });
        }
      }
      if (results.at(-1)?.id === m.id) onEvent(m, results.at(-1));
    } else if (new Date(m.creditsResetAt) <= now && (m.status === 'active' || m.status === 'cancelled')) {
      changed = true;
      m.credits = { ...m.includes };
      m.creditsResetAt = addMonths(m.creditsResetAt, 1);
      results.push({ id: m.id, result: 'credits-reset' });
    }

    if (changed) await saveMember(store, m);
  }
  return results;
}
