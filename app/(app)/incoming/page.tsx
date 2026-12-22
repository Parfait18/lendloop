"use client";

import { useMutation, useQuery } from "convex/react";
import { useState } from "react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import LoanCard from "@/components/LoanCard";
import { Button, EmptyState, ErrorText, PageTitle } from "@/components/ui";
import { useToday } from "@/lib/date";
import { toErrorMessage } from "@/lib/errors";

export default function IncomingRequestsPage() {
  const loans = useQuery(api.loans.incomingRequests, { today: useToday() });
  const decide = useMutation(api.loans.decide);
  const markReturned = useMutation(api.loans.markReturned);
  const [error, setError] = useState<string | null>(null);

  async function run(action: () => Promise<unknown>) {
    setError(null);
    try {
      await action();
    } catch (e) {
      setError(toErrorMessage(e));
    }
  }

  const answer = (loanId: Id<"loans">, decision: "approve" | "decline") => run(() => decide({ loanId, decision }));

  return (
    <div className="space-y-6">
      <PageTitle title="Incoming requests" subtitle="Requests from neighbors for your tools." />
      {error && <ErrorText>{error}</ErrorText>}
      {loans === undefined ? (
        <p className="text-stone-500">Loading…</p>
      ) : loans.length === 0 ? (
        <EmptyState>No requests for your tools yet.</EmptyState>
      ) : (
        <ul className="space-y-4">
          {loans.map((loan) => (
            <li key={loan._id}>
              <LoanCard loan={loan} counterpart={`Requested by ${loan.borrowerName}`}>
                {loan.status === "requested" && (
                  <>
                    <Button onClick={() => answer(loan._id, "approve")}>Approve</Button>
                    <Button variant="secondary" onClick={() => answer(loan._id, "decline")}>
                      Decline
                    </Button>
                  </>
                )}
                {loan.status === "approved" && (
                  <Button onClick={() => run(() => markReturned({ loanId: loan._id }))}>Mark as returned</Button>
                )}
              </LoanCard>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
