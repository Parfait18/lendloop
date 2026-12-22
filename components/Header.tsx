"use client";

import { SignInButton, UserButton } from "@clerk/nextjs";
import { Authenticated, Unauthenticated, useQuery } from "convex/react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { api } from "@/convex/_generated/api";
import { Button } from "./ui";

const LINKS = [
  { href: "/tools", label: "All tools" },
  { href: "/my-listings", label: "My listings" },
  { href: "/my-requests", label: "My requests" },
  { href: "/incoming", label: "Incoming requests" },
];

export default function Header() {
  return (
    <header className="border-b border-stone-200 bg-white">
      <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-3">
        <Link href="/" className="text-lg font-bold text-brand-700">
          LendLoop
        </Link>
        <Authenticated>
          <SignedInNav />
        </Authenticated>
        <Unauthenticated>
          <SignInButton mode="modal">
            <Button>Sign in</Button>
          </SignInButton>
        </Unauthenticated>
      </div>
    </header>
  );
}

function SignedInNav() {
  const pathname = usePathname();
  const me = useQuery(api.users.me);
  const links = me?.role === "admin" ? [...LINKS, { href: "/admin", label: "Admin" }] : LINKS;

  return (
    <nav className="flex flex-wrap items-center gap-1 text-sm">
      {links.map((link) => (
        <Link
          key={link.href}
          href={link.href}
          className={`rounded-md px-3 py-1.5 ${
            pathname.startsWith(link.href) ? "bg-brand-50 font-semibold text-brand-700" : "text-stone-700 hover:bg-stone-100"
          }`}
        >
          {link.label}
        </Link>
      ))}
      <span className="ml-2">
        <UserButton />
      </span>
    </nav>
  );
}
