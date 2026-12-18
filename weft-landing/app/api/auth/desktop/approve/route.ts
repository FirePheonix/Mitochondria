import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, desktopRequest, originOf, readSession, sameOrigin, signDesktopCode } from "@/lib/auth";

/**
 * The user pressed Allow on /auth/desktop. Hand a one-time code to the app's
 * loopback listener. Only 127.0.0.1 is ever a target, and only by POST from
 * our own page.
 */
export async function POST(req: NextRequest) {
  if (!sameOrigin(req)) return new Response("cross-site request refused", { status: 403 });
  const form = await req.formData();
  const q = desktopRequest({
    port: form.get("port") as string | null,
    state: form.get("state") as string | null,
    challenge: form.get("challenge") as string | null,
    device: form.get("device") as string | null,
  });
  if (!q) return new Response("bad sign-in request", { status: 400 });
  const user = await readSession(req.cookies.get(SESSION_COOKIE)?.value);
  if (!user) return NextResponse.redirect(`${originOf(req)}/login`, 303);
  const code = await signDesktopCode(user, q.challenge);
  const target = new URL(`http://127.0.0.1:${q.port}/callback`);
  target.searchParams.set("code", code);
  target.searchParams.set("state", q.state);
  return NextResponse.redirect(target, 303);
}
