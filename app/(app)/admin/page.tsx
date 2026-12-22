"use client";

import { useMutation, usePaginatedQuery, useQuery } from "convex/react";
import { useState } from "react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { CATEGORY_LABELS } from "@/convex/lib/constants";
import LoanCard from "@/components/LoanCard";
import { Badge, Button, Card, EmptyState, ErrorText, PageTitle } from "@/components/ui";
import { useToday } from "@/lib/date";
import { formatRelative } from "@/lib/format";
import { toErrorMessage } from "@/lib/errors";

const PAGE_SIZE = 20;

export default function AdminPage() {
  const me = useQuery(api.users.me);
  if (me === undefined) return <p className="text-stone-500">Loading…</p>;
  // UI convenience only: every admin query and mutation re-checks the role in Convex.
  if (me?.role !== "admin") return <ErrorText>This page is reserved for administrators.</ErrorText>;
  return <AdminDashboard />;
}

function AdminDashboard() {
  const loans = usePaginatedQuery(api.admin.listLoans, { today: useToday() }, { initialNumItems: PAGE_SIZE });
  const listings = usePaginatedQuery(api.admin.listListings, {}, { initialNumItems: PAGE_SIZE });
  const lenders = useQuery(api.admin.listLenders);
  const problems = useQuery(api.admin.deliveryProblems);
  const removeListing = useMutation(api.admin.removeListing);
  const setTrusted = useMutation(api.admin.setTrustedLender);
  const [error, setError] = useState<string | null>(null);

  async function run(action: () => Promise<unknown>) {
    setError(null);
    try {
      await action();
    } catch (e) {
      setError(toErrorMessage(e));
    }
  }

  function handleRemove(toolId: Id<"tools">, name: string) {
    if (!window.confirm(`Remove "${name}"? Open requests will be declined.`)) return;
    void run(() => removeListing({ toolId }));
  }

  return (
    <div className="space-y-10">
      <PageTitle title="Admin" subtitle="Moderate listings, review loans and automation health." />
      {error && <ErrorText>{error}</ErrorText>}

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Automation health</h2>
        {problems === undefined ? (
          <p className="text-stone-500">Loading…</p>
        ) : problems.failedNotifications.length === 0 && problems.workflowErrors.length === 0 ? (
          <EmptyState>No failed deliveries or workflow errors.</EmptyState>
        ) : (
          <Card>
            <ul className="space-y-2 text-sm">
              {problems.failedNotifications.map((n) => (
                <li key={n._id}>
                  <Badge tone="red">Notification</Badge> {n.event} failed after {n.attempts} attempts
                  {n.lastError && `: ${n.lastError}`} · {formatRelative(n.at)}
                </li>
              ))}
              {problems.workflowErrors.map((e) => (
                <li key={e._id}>
                  <Badge tone="red">n8n</Badge> {e.workflowName} / {e.nodeName}: {e.message} · {formatRelative(e.at)}
                </li>
              ))}
            </ul>
          </Card>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Lenders</h2>
        <Card>
          {lenders === undefined ? (
            <p className="text-stone-500">Loading…</p>
          ) : (
            <ul className="divide-y divide-stone-100">
              {lenders.map((user) => (
                <li key={user._id} className="flex items-center justify-between gap-3 py-2">
                  <span>
                    {user.name} {user.role === "admin" && <Badge tone="stone">admin</Badge>}{" "}
                    {user.trustedLender && <Badge tone="green">Trusted Lender</Badge>}
                  </span>
                  <Button
                    variant="secondary"
                    onClick={() => run(() => setTrusted({ userId: user._id, trusted: !user.trustedLender }))}
                  >
                    {user.trustedLender ? "Remove trusted" : "Mark trusted"}
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Listings</h2>
        <Card>
          <ul className="divide-y divide-stone-100">
            {listings.results.map((tool) => (
              <li key={tool._id} className="flex items-center justify-between gap-3 py-2">
                <span>
                  {tool.name} <span className="text-sm text-stone-500">· {CATEGORY_LABELS[tool.category]} · {tool.ownerName}</span>
                </span>
                <Button variant="danger" onClick={() => handleRemove(tool._id, tool.name)}>
                  Remove
                </Button>
              </li>
            ))}
          </ul>
          {listings.status === "CanLoadMore" && (
            <Button variant="secondary" onClick={() => listings.loadMore(PAGE_SIZE)}>
              Load more
            </Button>
          )}
        </Card>
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">All loans</h2>
        {loans.status === "LoadingFirstPage" ? (
          <p className="text-stone-500">Loading…</p>
        ) : loans.results.length === 0 ? (
          <EmptyState>No loans yet.</EmptyState>
        ) : (
          <ul className="space-y-3">
            {loans.results.map((loan) => (
              <li key={loan._id}>
                <LoanCard loan={loan} counterpart={`${loan.borrowerName} borrows from ${loan.ownerName}`} />
              </li>
            ))}
          </ul>
        )}
        {loans.status === "CanLoadMore" && (
          <Button variant="secondary" onClick={() => loans.loadMore(PAGE_SIZE)}>
            Load more
          </Button>
        )}
      </section>
    </div>
  );
}
