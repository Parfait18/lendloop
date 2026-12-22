"use client";

import { useMutation, useQuery } from "convex/react";
import { useState } from "react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import LoanCard from "@/components/LoanCard";
import { Button, EmptyState, ErrorText, PageTitle } from "@/components/ui";
import { useToday } from "@/lib/date";
import { toErrorMessage } from "@/lib/errors";

export default function MyRequestsPage() {
  const loans = useQuery(api.loans.myRequests, { today: useToday() });
  const cancelRequest = useMutation(api.loans.cancelRequest);
  const [error, setError] = useState<string | null>(null);

  async function handleCancel(loanId: Id<"loans">) {
    setError(null);
    try {
      await cancelRequest({ loanId });
    } catch (e) {
      setError(toErrorMessage(e));
    }
  }

  return (
    <div className="space-y-6">
      <PageTitle title="My requests" subtitle="Tools you asked to borrow." />
      {error && <ErrorText>{error}</ErrorText>}
      {loans === undefined ? (
        <p className="text-stone-500">Loading…</p>
      ) : loans.length === 0 ? (
        <EmptyState>You have not requested anything yet.</EmptyState>
      ) : (
        <ul className="space-y-4">
          {loans.map((loan) => (
            <li key={loan._id}>
              <LoanCard loan={loan} counterpart={`From ${loan.ownerName}`}>
                {loan.status === "requested" && (
                  <Button variant="secondary" onClick={() => handleCancel(loan._id)}>
                    Cancel request
                  </Button>
                )}
              </LoanCard>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
