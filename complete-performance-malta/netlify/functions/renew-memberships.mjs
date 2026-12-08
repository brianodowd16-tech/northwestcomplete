// Scheduled daily: charges memberships that are due, using the stored card.
import { loadConfig } from '../../lib/mypos.mjs';
import { getStore } from '../../lib/schedule.mjs';
import { renewDue } from '../../lib/members.mjs';
import { findPlan } from '../../lib/catalogue.mjs';
import { sendEmail } from '../../lib/notify-email.mjs';

export default async () => {
  const cfg = loadConfig();
  const results = await renewDue(await getStore(), cfg, {
    onEvent: (m, r) => {
      if (r.result === 'renewed') return;
      const plan = findPlan(m.plan);
      sendEmail({
        subject: r.result === 'failed' ? `Membership payment failed: ${m.customer?.name}` : `Membership ended: ${m.customer?.name}`,
        text: `${plan.name}, €${plan.monthly}/month\nMember: ${m.customer?.name}\nEmail:  ${m.customer?.email}\nPhone:  ${m.customer?.phone}\n${r.reason ? `Reason: ${r.reason}\n` : ''}Attempts: ${m.failedAttempts}`,
      }).catch(e => console.error('email failed:', e.message));
    },
  });
  console.log('renewals:', JSON.stringify(results));
};

export const config = { schedule: '0 6 * * *' };
