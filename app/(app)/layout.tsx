"use client";

import { SignInButton } from "@clerk/nextjs";
import { AuthLoading, Authenticated, Unauthenticated } from "convex/react";
import type { ReactNode } from "react";
import EnsureUser from "@/components/EnsureUser";
import { Button } from "@/components/ui";

export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <AuthLoading>
        <p className="text-stone-500">Loading…</p>
      </AuthLoading>
      <Unauthenticated>
        <div className="rounded-xl border border-stone-200 bg-white p-6">
          <p className="mb-4">Please sign in to lend or borrow.</p>
          <SignInButton mode="modal">
            <Button>Sign in</Button>
          </SignInButton>
        </div>
      </Unauthenticated>
      <Authenticated>
        <EnsureUser>{children}</EnsureUser>
      </Authenticated>
    </>
  );
}
