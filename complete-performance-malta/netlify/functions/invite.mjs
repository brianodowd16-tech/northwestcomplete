// GET /api/invite?invite=<token>  → { valid }
// Lets the page show the friend price only for a genuine member invite.
import { getStore } from '../../lib/schedule.mjs';
import { validInviter } from '../../lib/members.mjs';
import { json } from '../../lib/http.mjs';

export default async req => {
  const inviter = await validInviter(await getStore(), new URL(req.url).searchParams.get('invite'));
  return json({ valid: Boolean(inviter) });
};

export const config = { path: '/api/invite' };
