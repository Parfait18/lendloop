"use client";

import { SignInButton } from "@clerk/nextjs";
import { Authenticated, Unauthenticated } from "convex/react";
import Link from "next/link";

const className =
  "inline-flex items-center rounded-lg bg-white px-5 py-2.5 font-semibold text-brand-900 hover:bg-brand-50";

export default function SignInCta() {
  return (
    <>
      <Unauthenticated>
        <SignInButton mode="modal">
          <button type="button" className={className}>
            Sign in to lend or borrow
          </button>
        </SignInButton>
      </Unauthenticated>
      <Authenticated>
        <Link href="/tools" className={className}>
          Browse tools
        </Link>
      </Authenticated>
    </>
  );
}
