/**
 * Mitochondria accounts: Google sign-in on the web, and the hand-off that signs in
 * the desktop app (see docs/accounts-and-sign-in.md).
 *
 * Stateless on purpose, so it runs as serverless functions with no database:
 *   - the web session is a signed JWT in an HTTP-only cookie;
 *   - the Google round trip keeps its state and PKCE verifier in a signed,
 *     short-lived cookie;
 *   - the desktop gets a one-time code (a 2-minute signed JWT bound to its
 *     PKCE challenge), which it trades for an app token.
 *
 * Environment (see .env.example):
 *   GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET  from Google Cloud console
 *   AUTH_SECRET                             32+ random bytes, base64 or hex
 *   AUTH_URL                                optional, the site's public origin
 *
 * Server-only: never import this from a client component.
 */
import { createHash, randomBytes } from "node:crypto";
import { createRemoteJWKSet, jwtVerify, SignJWT, type JWTPayload } from "jose";

export type User = { sub: string; email: string; name: string; picture?: string };

export const SESSION_COOKIE = "weft_session";
export const OAUTH_COOKIE = "weft_oauth";
export const SESSION_DAYS = 30;
export const APP_TOKEN_DAYS = 30;

const ISSUER = "weft";
const AUD_SESSION = "weft:web";
const AUD_OAUTH = "weft:oauth";
const AUD_CODE = "weft:desktop-code";
const AUD_APP = "weft:app";

const GOOGLE_AUTH = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN = "https://oauth2.googleapis.com/token";
const GOOGLE_JWKS = createRemoteJWKSet(new URL("https://www.googleapis.com/oauth2/v3/certs"));

/** What is missing before sign-in can work, or an empty list. */
export function missingConfig(): string[] {
  const out: string[] = [];
  if (!process.env.GOOGLE_CLIENT_ID) out.push("GOOGLE_CLIENT_ID");
  if (!process.env.GOOGLE_CLIENT_SECRET) out.push("GOOGLE_CLIENT_SECRET");
  if ((process.env.AUTH_SECRET ?? "").length < 32) out.push("AUTH_SECRET");
  return out;
}

function secret(): Uint8Array {
  const s = process.env.AUTH_SECRET ?? "";
  if (s.length < 32) throw new Error("AUTH_SECRET is missing or shorter than 32 characters");
  return new TextEncoder().encode(s);
}

/** The site's public origin: AUTH_URL if set, otherwise the request's. */
export function originOf(req: Request): string {
  const fixed = process.env.AUTH_URL?.replace(/\/+$/, "");
  return fixed || new URL(req.url).origin;
}

export const b64url = (buf: Buffer) => buf.toString("base64url");
export const randomToken = (bytes = 32) => b64url(randomBytes(bytes));
export const pkceChallenge = (verifier: string) => b64url(createHash("sha256").update(verifier).digest());

/** Only same-site paths may be a "next" target: "/x", never "//x" or "/\x". */
export function safeNext(next: string | null | undefined, fallback = "/account"): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return fallback;
  return next;
}

async function sign(claims: JWTPayload, aud: string, seconds: number): Promise<string> {
  return new SignJWT(claims)
    .setProtectedHeader({ alg: "HS256" })
    .setIssuer(ISSUER)
    .setAudience(aud)
    .setIssuedAt()
    .setExpirationTime(Math.floor(Date.now() / 1000) + seconds)
    .sign(secret());
}

async function verify<T>(token: string | undefined, aud: string): Promise<(T & JWTPayload) | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secret(), { issuer: ISSUER, audience: aud, algorithms: ["HS256"] });
    return payload as T & JWTPayload;
  } catch {
    return null;
  }
}

const userOf = (p: JWTPayload & Partial<User>): User | null =>
  p.sub && p.email ? { sub: p.sub, email: p.email, name: p.name ?? p.email, picture: p.picture } : null;

/* ---------- web session ---------- */

export const signSession = (u: User) => sign({ ...u }, AUD_SESSION, SESSION_DAYS * 86400);

export async function readSession(token: string | undefined): Promise<User | null> {
  if (missingConfig().length) return null;
  const p = await verify<Partial<User>>(token, AUD_SESSION);
  return p ? userOf(p) : null;
}

export function cookieOptions(req: Request, maxAgeSeconds: number) {
  return {
    httpOnly: true,
    secure: originOf(req).startsWith("https://"),
    sameSite: "lax" as const,
    path: "/",
    maxAge: maxAgeSeconds,
  };
}

/* ---------- Google ---------- */

type OAuthState = { state: string; verifier: string; next: string };

export async function startGoogle(req: Request, next: string): Promise<{ url: string; cookie: string }> {
  const st: OAuthState = { state: randomToken(16), verifier: randomToken(32), next: safeNext(next) };
  const url = new URL(GOOGLE_AUTH);
  url.search = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID!,
    redirect_uri: `${originOf(req)}/api/auth/google/callback`,
    response_type: "code",
    scope: "openid email profile",
    state: st.state,
    code_challenge: pkceChallenge(st.verifier),
    code_challenge_method: "S256",
    prompt: "select_account",
  }).toString();
  return { url: url.toString(), cookie: await sign({ ...st }, AUD_OAUTH, 600) };
}

export async function finishGoogle(req: Request, cookie: string | undefined): Promise<{ user: User; next: string }> {
  const params = new URL(req.url).searchParams;
  const st = await verify<OAuthState>(cookie, AUD_OAUTH);
  if (!st) throw new Error("expired");
  if (params.get("error")) throw new Error(params.get("error") === "access_denied" ? "cancelled" : "google");
  if (!params.get("state") || params.get("state") !== st.state) throw new Error("state");
  const code = params.get("code");
  if (!code) throw new Error("google");

  const res = await fetch(GOOGLE_TOKEN, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: process.env.GOOGLE_CLIENT_ID!,
      client_secret: process.env.GOOGLE_CLIENT_SECRET!,
      redirect_uri: `${originOf(req)}/api/auth/google/callback`,
      grant_type: "authorization_code",
      code_verifier: st.verifier,
    }),
    cache: "no-store",
  });
  if (!res.ok) throw new Error("google");
  const { id_token } = (await res.json()) as { id_token?: string };
  if (!id_token) throw new Error("google");

  const { payload } = await jwtVerify(id_token, GOOGLE_JWKS, {
    issuer: ["https://accounts.google.com", "accounts.google.com"],
    audience: process.env.GOOGLE_CLIENT_ID!,
  });
  const p = payload as JWTPayload & { email?: string; email_verified?: boolean; name?: string; picture?: string };
  if (!p.sub || !p.email || p.email_verified !== true) throw new Error("unverified");
  return {
    // The Google account id, namespaced so another provider can be added later.
    user: { sub: `google:${p.sub}`, email: p.email, name: p.name || p.email, picture: p.picture },
    next: st.next,
  };
}

/* ---------- desktop hand-off ---------- */

/** A desktop request is valid if its port is a normal user port and its state and challenge look like PKCE values. */
export function desktopRequest(q: { port?: string | null; state?: string | null; challenge?: string | null; device?: string | null }) {
  const port = Number(q.port);
  const okB64 = (s?: string | null, min = 16) => !!s && s.length >= min && s.length <= 128 && /^[A-Za-z0-9_-]+$/.test(s);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) return null;
  if (!okB64(q.state) || !okB64(q.challenge, 43)) return null;
  const device = (q.device ?? "").replace(/[^\p{L}\p{N} ._'-]/gu, "").slice(0, 60) || "this computer";
  return { port, state: q.state!, challenge: q.challenge!, device };
}

export const signDesktopCode = (u: User, challenge: string) => sign({ ...u, ch: challenge }, AUD_CODE, 120);

/** Trade a one-time code and the PKCE verifier for an app token. */
export async function exchangeDesktopCode(code: string, verifier: string): Promise<{ token: string; user: User; expires_at: number } | null> {
  const p = await verify<Partial<User> & { ch?: string }>(code, AUD_CODE);
  if (!p || !p.ch || typeof verifier !== "string" || verifier.length < 43) return null;
  if (pkceChallenge(verifier) !== p.ch) return null;
  const user = userOf(p);
  if (!user) return null;
  const token = await sign({ ...user }, AUD_APP, APP_TOKEN_DAYS * 86400);
  return { token, user, expires_at: Date.now() + APP_TOKEN_DAYS * 86400_000 };
}

/** The user an app token (Authorization: Bearer ...) belongs to. */
export async function readAppToken(req: Request): Promise<User | null> {
  const h = req.headers.get("authorization") ?? "";
  const m = /^Bearer\s+(.+)$/i.exec(h);
  if (!m || missingConfig().length) return null;
  const p = await verify<Partial<User>>(m[1], AUD_APP);
  return p ? userOf(p) : null;
}

/** Same-origin check for form posts, on top of SameSite=Lax cookies. */
export function sameOrigin(req: Request): boolean {
  const o = req.headers.get("origin");
  return !o || o === originOf(req) || o === new URL(req.url).origin;
}
