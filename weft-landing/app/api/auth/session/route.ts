import type { NextRequest } from "next/server";
import { SESSION_COOKIE, readSession } from "@/lib/auth";

/** The signed-in web user, or { user: null }. */
export async function GET(req: NextRequest) {
  const user = await readSession(req.cookies.get(SESSION_COOKIE)?.value);
  return Response.json({ user }, { headers: { "cache-control": "no-store" } });
}
