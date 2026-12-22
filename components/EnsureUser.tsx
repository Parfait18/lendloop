"use client";

import { useMutation } from "convex/react";
import { useEffect, useState, type ReactNode } from "react";
import { api } from "@/convex/_generated/api";
import { ErrorText } from "./ui";
import { toErrorMessage } from "@/lib/errors";

/** Makes sure the signed-in Clerk user has a Convex row before rendering protected pages. */
export default function EnsureUser({ children }: { children: ReactNode }) {
  const storeUser = useMutation(api.users.store);
  const [isReady, setIsReady] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let isActive = true;
    storeUser()
      .then(() => isActive && setIsReady(true))
      .catch((e: unknown) => isActive && setError(toErrorMessage(e)));
    return () => {
      isActive = false;
    };
  }, [storeUser]);

  if (error) return <ErrorText>{error}</ErrorText>;
  if (!isReady) return <p className="text-stone-500">Loading your account…</p>;
  return <>{children}</>;
}
