import { clock, openShift } from "@round/db/growth";
import { toggleBreak } from "@round/db/workforce";
import { currentStaff, errorJson, json } from "@/lib/server";

export async function GET() {
  const staff = await currentStaff();
  if (!staff) return json({ error: "Sign in" }, 401);
  const s = await openShift(staff);
  return json({ clockedIn: !!s, since: s?.clockIn ?? null, onBreak: !!s?.breakStartedAt });
}

/** Clock in, clock out, or start/end a break (unpaid, recorded for the Working Time Act). */
export async function POST(req: Request) {
  try {
    const staff = await currentStaff();
    if (!staff) return json({ error: "Sign in" }, 401);
    const { action } = (await req.json()) as { action: "in" | "out" | "break" };
    if (action === "break") {
      const s = await toggleBreak(staff);
      return json({ clockedIn: true, since: s.clockIn, onBreak: !!s.breakStartedAt });
    }
    const s = await clock(staff, action === "out" ? "out" : "in");
    return json({ clockedIn: !s.clockOut, since: s.clockIn, onBreak: false });
  } catch (e) {
    return errorJson(e);
  }
}
