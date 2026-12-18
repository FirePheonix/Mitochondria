import { NextResponse, type NextRequest } from "next/server";
import { OAUTH_COOKIE, cookieOptions, missingConfig, originOf, startGoogle } from "@/lib/auth";

/** Start Google sign-in: GET /api/auth/google?next=/account */
export async function GET(req: NextRequest) {
  const next = req.nextUrl.searchParams.get("next") ?? "/account";
  if (missingConfig().length) {
    return NextResponse.redirect(`${originOf(req)}/login?error=not_configured`, 303);
  }
  const { url, cookie } = await startGoogle(req, next);
  const res = NextResponse.redirect(url, 303);
  res.cookies.set(OAUTH_COOKIE, cookie, cookieOptions(req, 600));
  return res;
}
