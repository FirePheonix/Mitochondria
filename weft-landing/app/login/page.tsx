import { Suspense } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { AuthShell, GoogleMark } from "@/components/auth-shell";
import { SESSION_COOKIE, missingConfig, readSession, safeNext } from "@/lib/auth";

export const metadata: Metadata = { title: "Sign in · Mitochondria" };

const ERRORS: Record<string, string> = {
  not_configured: "Google sign-in isn't set up on this server yet.",
  cancelled: "Sign-in was cancelled.",
  expired: "That sign-in took too long. Try again.",
  state: "That sign-in link didn't match. Try again.",
  unverified: "Your Google account's email isn't verified.",
  google: "Google didn't complete the sign-in. Try again.",
};

async function LoginForm({ searchParams }: { searchParams: Promise<{ next?: string; error?: string }> }) {
  const { next, error } = await searchParams;
  const target = safeNext(next);
  const user = await readSession((await cookies()).get(SESSION_COOKIE)?.value);
  if (user) redirect(target);
  const missing = missingConfig();
  return (
    <>
      <h1 className="auth-title">Sign in to Mitochondria</h1>
      <p className="auth-sub">One account for the desktop app, your phone and the web. New here? Signing in creates it.</p>
      {error && <p className="auth-error">{ERRORS[error] ?? ERRORS.google}</p>}
      <form action="/api/auth/google" method="get" className="mt-6">
        <input type="hidden" name="next" value={target} />
        <button type="submit" className="btn lg primary w-full">
          <GoogleMark className="size-[18px]" /> Continue with Google
        </button>
      </form>
      {missing.length > 0 && (
        <p className="mt-4 font-mono text-[11.5px] text-faint">Server setup: set {missing.join(", ")}. See .env.example.</p>
      )}
    </>
  );
}

export default function Login(props: PageProps<"/login">) {
  return (
    <AuthShell>
      <Suspense fallback={<div className="h-40" />}>
        <LoginForm searchParams={props.searchParams as Promise<{ next?: string; error?: string }>} />
      </Suspense>
    </AuthShell>
  );
}
