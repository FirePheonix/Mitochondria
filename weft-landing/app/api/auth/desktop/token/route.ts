import { exchangeDesktopCode } from "@/lib/auth";

/** The desktop app trades { code, verifier } for an app token. */
export async function POST(req: Request) {
  let body: { code?: unknown; verifier?: unknown };
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "invalid_request" }, { status: 400 });
  }
  if (typeof body.code !== "string" || typeof body.verifier !== "string") {
    return Response.json({ error: "invalid_request" }, { status: 400 });
  }
  const out = await exchangeDesktopCode(body.code, body.verifier);
  if (!out) return Response.json({ error: "invalid_grant" }, { status: 400 });
  return Response.json(out, { headers: { "cache-control": "no-store" } });
}
