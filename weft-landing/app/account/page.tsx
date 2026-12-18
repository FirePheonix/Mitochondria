import Link from "next/link";
import { Suspense } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { AuthShell } from "@/components/auth-shell";
import { SESSION_COOKIE, readSession } from "@/lib/auth";

export const metadata: Metadata = { title: "Your account · Mitochondria" };

async function Account() {
  const user = await readSession((await cookies()).get(SESSION_COOKIE)?.value);
  if (!user) redirect("/login?next=/account");
  return (
    <>
      <div className="flex items-center gap-3">
        {user.picture ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={user.picture} alt="" width={44} height={44} referrerPolicy="no-referrer" className="size-11 rounded-full" />
        ) : (
          <span className="grid size-11 place-items-center rounded-full bg-chip-2 text-[17px] font-semibold text-hi">{user.name[0]}</span>
        )}
        <div className="min-w-0">
          <div className="truncate text-[16px] font-medium text-hi">{user.name}</div>
          <div className="truncate text-[13px] text-mut">{user.email}</div>
        </div>
      </div>
      <p className="auth-sub mt-6">
        You&apos;re signed in. In the desktop app, open Settings and choose Sign in with Google: it brings you here to approve it.
      </p>
      <div className="mt-6 flex gap-2">
        <Link href="/#download" className="btn flex-1">
          Get the app
        </Link>
        <form action="/api/auth/signout" method="post" className="flex-1">
          <button type="submit" className="btn w-full">
            Sign out
          </button>
        </form>
      </div>
    </>
  );
}

export default function AccountPage() {
  return (
    <AuthShell>
      <Suspense fallback={<div className="h-40" />}>
        <Account />
      </Suspense>
    </AuthShell>
  );
}
