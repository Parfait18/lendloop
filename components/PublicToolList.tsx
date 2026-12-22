"use client";

import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { CATEGORY_LABELS } from "@/convex/lib/constants";
import { useToday } from "@/lib/date";
import { EmptyState } from "./ui";

export default function PublicToolList() {
  const tools = useQuery(api.tools.listPublic, { today: useToday() });
  if (tools === undefined) return <p className="text-stone-500">Loading tools…</p>;
  if (tools.length === 0) return <EmptyState>No tools listed yet. Be the first to lend one!</EmptyState>;

  return (
    <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {tools.map((tool) => (
        <li key={tool._id} className="rounded-xl border border-stone-200 bg-white px-4 py-3">
          <p className="font-medium">{tool.name}</p>
          <p className="text-sm text-stone-600">{CATEGORY_LABELS[tool.category]}</p>
        </li>
      ))}
    </ul>
  );
}
