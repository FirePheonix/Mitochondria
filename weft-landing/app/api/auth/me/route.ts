import { readAppToken } from "@/lib/auth";

/** Who an app token belongs to: GET with Authorization: Bearer <token>. */
export async function GET(req: Request) {
  const user = await readAppToken(req);
  if (!user) return Response.json({ error: "unauthorized" }, { status: 401 });
  return Response.json({ user }, { headers: { "cache-control": "no-store" } });
}
