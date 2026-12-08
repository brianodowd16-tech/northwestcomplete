import { NextResponse, type NextRequest } from "next/server";
import { marketFromHost } from "@/lib/site";

// All requests are served by the Malta site; pages live under /[market] with the single market "mt".
// Pages live under /[market]; the visitor never sees that prefix.
export function middleware(request: NextRequest) {
  const market = marketFromHost();
  const url = request.nextUrl.clone();
  url.pathname = `/${market}${url.pathname === "/" ? "" : url.pathname}`;
  return NextResponse.rewrite(url);
}

export const config = {
  matcher: ["/((?!api|_next|images|icon.svg|favicon.ico|robots.txt|sitemap.xml).*)"],
};
