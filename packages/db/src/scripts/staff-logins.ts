// One-off: give everyone a firstname.surname username and reset every staff password to the starter
// password (1234), which each person must change at their next sign-in. Run on the server:
//   bash deploy/hostinger/staff-logins.sh
import { ensureStaffUsernames, resetAllStaffToStarter } from "../admin";
import { pool, systemDb } from "../index";
import * as t from "../schema";
import { asc } from "drizzle-orm";

async function main() {
  const named = await ensureStaffUsernames();
  const reset = await resetAllStaffToStarter();
  const list = await systemDb().select({ name: t.staffUser.name, username: t.staffUser.username }).from(t.staffUser).orderBy(asc(t.staffUser.name));
  console.log(`${named} usernames added; ${reset} passwords set to the starter password (each must be changed at next sign-in).`);
  for (const s of list) console.log(`  ${s.username}  (${s.name})`);
  await pool().end();
}
main().catch((e) => { console.error(e); process.exit(1); });
