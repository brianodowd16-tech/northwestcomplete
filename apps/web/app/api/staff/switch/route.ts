import { switchTarget } from "@round/db/group";
import { currentStaff, json, startStaffSession } from "@/lib/server";

/** A manager opens another venue of the same business where they have a manager account (same email). */
export async function POST(req: Request) {
  const staff = await currentStaff();
  if (!staff) return json({ error: "Sign in" }, 401);
  const { slug } = (await req.json().catch(() => ({}))) as { slug?: string };
  const target = await switchTarget(staff, String(slug ?? ""));
  if (!target) return json({ error: "You don't have a manager account at that venue" }, 403);
  await startStaffSession(target);
  return json({ message: "Switched", href: `/office/${slug}` });
}
