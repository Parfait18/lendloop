"use client";

import { useMutation } from "convex/react";
import { useState, type FormEvent } from "react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Button, ErrorText, Input } from "./ui";
import { toErrorMessage } from "@/lib/errors";

import { todayIso as today } from "@/lib/date";

export default function BorrowForm({ toolId, onDone }: { toolId: Id<"tools">; onDone: () => void }) {
  const requestBorrow = useMutation(api.loans.requestBorrow);
  const [startDate, setStartDate] = useState(today());
  const [endDate, setEndDate] = useState(today());
  const [error, setError] = useState<string | null>(null);
  const [isSent, setIsSent] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setIsSubmitting(true);
    try {
      await requestBorrow({ toolId, startDate, endDate });
      setIsSent(true);
    } catch (e) {
      setError(toErrorMessage(e));
    } finally {
      setIsSubmitting(false);
    }
  }

  if (isSent) {
    return (
      <div className="flex items-center justify-between gap-3 rounded-lg bg-brand-50 px-3 py-2 text-sm text-brand-700">
        Request sent. The lender has been notified.
        <Button variant="secondary" onClick={onDone}>
          Close
        </Button>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-3">
      <div className="grid grid-cols-2 gap-3">
        <label className="flex flex-col gap-1 text-sm font-medium">
          From
          <Input type="date" required min={today()} value={startDate} onChange={(e) => setStartDate(e.target.value)} />
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium">
          Until
          <Input type="date" required min={startDate} value={endDate} onChange={(e) => setEndDate(e.target.value)} />
        </label>
      </div>
      {error && <ErrorText>{error}</ErrorText>}
      <div className="flex gap-2">
        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting ? "Sending…" : "Send request"}
        </Button>
        <Button type="button" variant="secondary" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
