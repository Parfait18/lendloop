"use client";

import { useMutation, useQuery } from "convex/react";
import { useState } from "react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { CATEGORY_LABELS, CONDITION_LABELS } from "@/convex/lib/constants";
import ToolForm, { type ToolFormValues } from "@/components/ToolForm";
import { Badge, Button, Card, EmptyState, ErrorText, PageTitle } from "@/components/ui";
import { useToday } from "@/lib/date";
import { toErrorMessage } from "@/lib/errors";

export default function MyListingsPage() {
  const listings = useQuery(api.tools.myListings, { today: useToday() });
  const createTool = useMutation(api.tools.create);
  const updateTool = useMutation(api.tools.update);
  const removeTool = useMutation(api.tools.remove);
  const [editingId, setEditingId] = useState<Id<"tools"> | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleRemove(toolId: Id<"tools">) {
    if (!window.confirm("Remove this listing? Pending requests will be declined.")) return;
    setError(null);
    try {
      await removeTool({ toolId });
    } catch (e) {
      setError(toErrorMessage(e));
    }
  }

  return (
    <div className="space-y-8">
      <PageTitle title="My listings" subtitle="Tools you are willing to lend." />

      <Card>
        <h2 className="mb-4 font-semibold">List a new tool</h2>
        <ToolForm submitLabel="List tool" onSubmit={(values: ToolFormValues) => createTool(values)} resetOnSuccess />
      </Card>

      {error && <ErrorText>{error}</ErrorText>}

      {listings === undefined ? (
        <p className="text-stone-500">Loading…</p>
      ) : listings.length === 0 ? (
        <EmptyState>You have not listed any tools yet.</EmptyState>
      ) : (
        <ul className="space-y-4">
          {listings.map((tool) => (
            <li key={tool._id}>
              <Card>
                {editingId === tool._id ? (
                  <ToolForm
                    initialValues={tool}
                    submitLabel="Save changes"
                    onSubmit={async (values) => {
                      await updateTool({ toolId: tool._id, ...values });
                      setEditingId(null);
                    }}
                    onCancel={() => setEditingId(null)}
                  />
                ) : (
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <h3 className="font-semibold">{tool.name}</h3>
                      <p className="text-sm text-stone-600">
                        {CATEGORY_LABELS[tool.category]} · {CONDITION_LABELS[tool.condition]}
                      </p>
                      {tool.description && <p className="mt-2 text-sm text-stone-700">{tool.description}</p>}
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge tone={tool.availability === "available" ? "green" : "amber"}>
                        {tool.availability === "available" ? "Available" : "On loan"}
                      </Badge>
                      <Button variant="secondary" onClick={() => setEditingId(tool._id)}>
                        Edit
                      </Button>
                      <Button variant="danger" onClick={() => handleRemove(tool._id)}>
                        Delete
                      </Button>
                    </div>
                  </div>
                )}
              </Card>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
