import { Suspense } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { AuthShell } from "@/components/auth-shell";
import { SESSION_COOKIE, desktopRequest, readSession } from "@/lib/auth";

export const metadata: Metadata = { title: "Sign in the app · Mitochondria" };

type Q = { port?: string; state?: string; challenge?: string; device?: string };

async function Approve({ searchParams }: { searchParams: Promise<Q> }) {
  const sp = await searchParams;
  const q = desktopRequest(sp);
  if (!q) {
    return (
      <>
        <h1 className="auth-title">This sign-in link isn&apos;t valid</h1>
        <p className="auth-sub">Start again from the Mitochondria app: Settings, then Sign in with Google.</p>
      </>
    );
  }
  const user = await readSession((await cookies()).get(SESSION_COOKIE)?.value);
  if (!user) {
    const back = `/auth/desktop?${new URLSearchParams({ port: String(q.port), state: q.state, challenge: q.challenge, device: q.device })}`;
    redirect(`/login?next=${encodeURIComponent(back)}`);
  }
  return (
    <>
      <h1 className="auth-title">Sign in to Mitochondria on {q.device}?</h1>
      <p className="auth-sub">
        The Mitochondria app on <span className="text-hi">{q.device}</span> will be signed in as <span className="text-hi">{user.email}</span>. Only
        continue if you just pressed Sign in in the app yourself.
      </p>
      <form action="/api/auth/desktop/approve" method="post" className="mt-6 flex gap-2">
        <input type="hidden" name="port" value={q.port} />
        <input type="hidden" name="state" value={q.state} />
        <input type="hidden" name="challenge" value={q.challenge} />
        <input type="hidden" name="device" value={q.device} />
        <a href="/account" className="btn lg flex-1">
          Cancel
        </a>
        <button type="submit" className="btn lg primary flex-1">
          Allow
        </button>
      </form>
    </>
  );
}

export default function DesktopSignIn(props: PageProps<"/auth/desktop">) {
  return (
    <AuthShell>
      <Suspense fallback={<div className="h-40" />}>
        <Approve searchParams={props.searchParams as Promise<Q>} />
      </Suspense>
    </AuthShell>
  );
}
