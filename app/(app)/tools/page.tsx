"use client";

import { usePaginatedQuery } from "convex/react";
import { useState } from "react";
import { api } from "@/convex/_generated/api";
import { CATEGORIES, CATEGORY_LABELS, CONDITION_LABELS, type Category } from "@/convex/lib/constants";
import BorrowForm from "@/components/BorrowForm";
import { useToday } from "@/lib/date";
import { Badge, Button, Card, EmptyState, PageTitle, Select } from "@/components/ui";

const PAGE_SIZE = 12;

export default function ToolsPage() {
  const today = useToday();
  const [category, setCategory] = useState<Category | "">("");
  const [openToolId, setOpenToolId] = useState<string | null>(null);
  const { results, status, loadMore } = usePaginatedQuery(
    api.tools.list,
    { today, category: category || undefined },
    { initialNumItems: PAGE_SIZE },
  );

  return (
    <div className="space-y-6">
      <PageTitle title="All tools" subtitle="Request a tool for the dates you need." />

      <label className="flex max-w-xs flex-col gap-1 text-sm font-medium">
        Category
        <Select value={category} onChange={(e) => setCategory(e.target.value as Category | "")}>
          <option value="">All categories</option>
          {CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {CATEGORY_LABELS[c]}
            </option>
          ))}
        </Select>
      </label>

      {status === "LoadingFirstPage" ? (
        <p className="text-stone-500">Loading tools…</p>
      ) : results.length === 0 ? (
        <EmptyState>No tools in this category yet.</EmptyState>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2">
          {results.map((tool) => (
            <li key={tool._id}>
              <Card>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="font-semibold">{tool.name}</h3>
                    <p className="text-sm text-stone-600">
                      {CATEGORY_LABELS[tool.category]} · {CONDITION_LABELS[tool.condition]}
                    </p>
                  </div>
                  {tool.availability === "available" ? (
                    <Badge tone="green">Available</Badge>
                  ) : tool.isOverdue ? (
                    <Badge tone="red">On loan · overdue</Badge>
                  ) : (
                    <Badge tone="amber">On loan until {tool.availableAgainAfter}</Badge>
                  )}
                </div>
                {tool.description && <p className="mt-3 text-sm text-stone-700">{tool.description}</p>}
                <p className="mt-3 text-xs text-stone-500">
                  Lent by {tool.isMine ? "you" : tool.ownerName}
                  {tool.ownerIsTrusted && " · ✓ Trusted Lender"}
                </p>
                {!tool.isMine && (
                  <div className="mt-4">
                    {openToolId === tool._id ? (
                      <BorrowForm toolId={tool._id} onDone={() => setOpenToolId(null)} />
                    ) : (
                      <Button variant="secondary" onClick={() => setOpenToolId(tool._id)}>
                        Request to borrow
                      </Button>
                    )}
                  </div>
                )}
              </Card>
            </li>
          ))}
        </ul>
      )}

      {status === "CanLoadMore" && (
        <Button variant="secondary" onClick={() => loadMore(PAGE_SIZE)}>
          Load more
        </Button>
      )}
    </div>
  );
}
