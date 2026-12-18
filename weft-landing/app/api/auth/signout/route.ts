import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, originOf, sameOrigin } from "@/lib/auth";

/** Sign out of the web: POST (a form), so a link elsewhere cannot do it. */
export async function POST(req: NextRequest) {
  if (!sameOrigin(req)) return new Response("cross-site request refused", { status: 403 });
  const res = NextResponse.redirect(`${originOf(req)}/login`, 303);
  res.cookies.delete(SESSION_COOKIE);
  return res;
}
