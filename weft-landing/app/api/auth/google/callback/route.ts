import { NextResponse, type NextRequest } from "next/server";
import { OAUTH_COOKIE, SESSION_COOKIE, SESSION_DAYS, cookieOptions, finishGoogle, originOf, signSession } from "@/lib/auth";

/** Google sends the browser back here with a code. */
export async function GET(req: NextRequest) {
  const origin = originOf(req);
  try {
    const { user, next } = await finishGoogle(req, req.cookies.get(OAUTH_COOKIE)?.value);
    const res = NextResponse.redirect(`${origin}${next}`, 303);
    res.cookies.set(SESSION_COOKIE, await signSession(user), cookieOptions(req, SESSION_DAYS * 86400));
    res.cookies.delete(OAUTH_COOKIE);
    return res;
  } catch (e) {
    const reason = e instanceof Error && /^(expired|cancelled|state|unverified)$/.test(e.message) ? e.message : "google";
    const res = NextResponse.redirect(`${origin}/login?error=${reason}`, 303);
    res.cookies.delete(OAUTH_COOKIE);
    return res;
  }
}
