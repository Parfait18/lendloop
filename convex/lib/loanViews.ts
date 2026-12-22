import type { Doc, Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";

// "approved" only holds active or upcoming loans (returns change the status), within a 90-day window.
export const MAX_APPROVED_PER_TOOL = 100;

export async function recentAutomationEvents(ctx: QueryCtx, loanId: Id<"loans">) {
  const events = await ctx.db
    .query("automationEvents")
    .withIndex("by_loan", (q) => q.eq("loanId", loanId))
    .order("desc")
    .take(5);
  return events.map((event) => ({
    _id: event._id,
    kind: event.kind,
    status: event.status,
    detail: event.detail,
    at: event.at,
  }));
}

/** Loan projection for the UI: names only, never e-mail addresses. */
export async function describeLoan(ctx: QueryCtx, loan: Doc<"loans">, today: string) {
  const [tool, owner, borrower, events] = await Promise.all([
    ctx.db.get("tools", loan.toolId),
    ctx.db.get("users", loan.ownerId),
    ctx.db.get("users", loan.borrowerId),
    recentAutomationEvents(ctx, loan._id),
  ]);
  return {
    _id: loan._id,
    _creationTime: loan._creationTime,
    toolId: loan.toolId,
    toolName: tool?.name ?? "Removed tool",
    ownerName: owner?.name ?? "Unknown",
    borrowerName: borrower?.name ?? "Unknown",
    startDate: loan.startDate,
    endDate: loan.endDate,
    status: loan.status,
    isOverdue: loan.status === "approved" && loan.endDate < today,
    events,
  };
}

/** The approved loan that currently holds the tool (started and not returned, overdue included). */
export async function currentLoan(ctx: QueryCtx, toolId: Id<"tools">, today: string) {
  const approved = await ctx.db
    .query("loans")
    .withIndex("by_tool_status", (q) => q.eq("toolId", toolId).eq("status", "approved"))
    .take(MAX_APPROVED_PER_TOOL);
  return approved.find((loan) => loan.startDate <= today) ?? null;
}
