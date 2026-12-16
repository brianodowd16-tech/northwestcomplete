import { NextResponse, type NextRequest } from "next/server";

/** Pages the marketing domain (MARKETING_HOST, e.g. northwestcomplete.com) serves; everything else goes to the app (APP_URL). */
const MARKETING_PATHS = ["/", "/pricing", "/terms", "/dpa", "/privacy"];

export function middleware(req: NextRequest) {
  const host = (req.headers.get("host") ?? "").toLowerCase().replace(/:\d+$/, "");
  const mk = (process.env.MARKETING_HOST ?? "").toLowerCase();
  if (mk && (host === mk || host === `www.${mk}`)) {
    const p = req.nextUrl.pathname;
    if (MARKETING_PATHS.includes(p) || p.startsWith("/_next/") || /\.(png|svg|ico|jpg|webp|txt|webmanifest)$/.test(p)) return NextResponse.next();
    const app = process.env.APP_URL;
    if (!app) return new NextResponse("Not found", { status: 404 });
    return NextResponse.redirect(new URL(p + req.nextUrl.search, app), 308);
  }
  if (!req.nextUrl.pathname.startsWith("/ops") && !req.nextUrl.pathname.startsWith("/api/ops")) return NextResponse.next();
  return opsGate(req);
}

// The operator console (/ops) is for Complete's own team: HTTP Basic auth against
// OPS_USER / OPS_PASSWORD. Without both set, it doesn't exist.
function opsGate(req: NextRequest) {
  const user = process.env.OPS_USER, pass = process.env.OPS_PASSWORD;
  if (!user || !pass || pass.length < 12) return new NextResponse("Not found", { status: 404 });
  const got = req.headers.get("authorization") ?? "";
  const expected = "Basic " + btoa(`${user}:${pass}`);
  if (got.length !== expected.length || !timingSafeEqual(got, expected)) return new NextResponse("Sign in", { status: 401, headers: { "WWW-Authenticate": 'Basic realm="Complete ops"' } });
  return NextResponse.next();
}

function timingSafeEqual(a: string, b: string) {
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export const config = { matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"] };
