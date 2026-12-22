import { v } from "convex/values";
import { internalMutation, internalQuery } from "./_generated/server";
import { firstName, isValidDate } from "./lib/validation";

/** Reminders returned per run, counted on eligible loans only, so skipped rows never starve the rest. */
const OVERDUE_BATCH = 200;
/** Upper bound on rows read per run, to keep the query within Convex read limits. */
const OVERDUE_SCAN_LIMIT = 2_000;

/** Overdue approved loans not yet reminded today, with only the fields a reminder needs. */
export const overdueLoans = internalQuery({
  args: { today: v.string() },
  handler: async (ctx, { today }) => {
    const overdue = ctx.db
      .query("loans")
      .withIndex("by_status_endDate", (q) => q.eq("status", "approved").lt("endDate", today));

    const result = [];
    let scanned = 0;
    for await (const loan of overdue) {
      if (result.length >= OVERDUE_BATCH || ++scanned > OVERDUE_SCAN_LIMIT) break;
      const reminderKey = `${loan._id}:${today}`;
      const alreadySent = await ctx.db
        .query("automationEvents")
        .withIndex("by_key", (q) => q.eq("idempotencyKey", reminderKey))
        .first();
      if (alreadySent?.status === "sent") continue;

      const [borrower, tool] = await Promise.all([ctx.db.get("users", loan.borrowerId), ctx.db.get("tools", loan.toolId)]);
      if (!borrower?.email || !tool) continue;
      result.push({
        loanId: loan._id as string,
        reminderKey,
        borrowerFirstName: firstName(borrower.name),
        borrowerEmail: borrower.email,
        toolName: tool.name,
        dueDate: loan.endDate,
      });
    }
    return result;
  },
});

/** Idempotent write-back: the same reminderKey never creates a second record. */
export const recordReminder = internalMutation({
  args: {
    loanId: v.string(),
    reminderKey: v.string(),
    status: v.union(v.literal("sent"), v.literal("failed")),
    error: v.optional(v.string()),
  },
  handler: async (ctx, { loanId, reminderKey, status, error }) => {
    const id = ctx.db.normalizeId("loans", loanId);
    if (!id) return { ok: false as const, reason: "unknown_loan" };
    const [keyLoanId, keyDate] = reminderKey.split(":");
    if (keyLoanId !== loanId || !keyDate || !isValidDate(keyDate)) {
      return { ok: false as const, reason: "invalid_reminder_key" };
    }
    const loan = await ctx.db.get("loans", id);
    if (!loan) return { ok: false as const, reason: "unknown_loan" };

    const existing = await ctx.db
      .query("automationEvents")
      .withIndex("by_key", (q) => q.eq("idempotencyKey", reminderKey))
      .first();
    const detail =
      status === "sent" ? "Overdue reminder sent" : `Overdue reminder failed${error ? `: ${error.slice(0, 120)}` : ""}`;

    if (existing) {
      if (existing.status === "sent") return { ok: true as const, duplicate: true };
      await ctx.db.patch("automationEvents", existing._id, { status, detail, at: Date.now() });
      return { ok: true as const, duplicate: false };
    }
    await ctx.db.insert("automationEvents", {
      loanId: id,
      kind: "overdue_reminder",
      status,
      detail,
      idempotencyKey: reminderKey,
      at: Date.now(),
    });
    return { ok: true as const, duplicate: false };
  },
});

/** Stores an n8n failure once per execution so retries of the error report stay idempotent. */
export const recordWorkflowError = internalMutation({
  args: {
    executionId: v.string(),
    workflowName: v.string(),
    nodeName: v.string(),
    message: v.string(),
  },
  handler: async (ctx, args) => {
    const executionId = args.executionId.slice(0, 64);
    const existing = await ctx.db
      .query("workflowErrors")
      .withIndex("by_execution", (q) => q.eq("executionId", executionId))
      .first();
    if (existing) return { ok: true, duplicate: true };
    await ctx.db.insert("workflowErrors", {
      executionId,
      workflowName: args.workflowName.slice(0, 120),
      nodeName: args.nodeName.slice(0, 120),
      message: args.message.slice(0, 500),
      at: Date.now(),
    });
    return { ok: true, duplicate: false };
  },
});
