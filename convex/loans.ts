import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, mutation, query, type MutationCtx } from "./_generated/server";
import { requireUser } from "./lib/auth";
import { LIMITS } from "./lib/constants";
import { fail } from "./lib/errors";
import { MAX_APPROVED_PER_TOOL, describeLoan } from "./lib/loanViews";
import { rangesOverlap, requireDateArg, todayUtc, validateLoanDates } from "./lib/validation";
import { enqueueNotification } from "./notifications";

const DAY_MS = 24 * 60 * 60 * 1000;

async function hasApprovedOverlap(
  ctx: MutationCtx,
  toolId: Id<"tools">,
  startDate: string,
  endDate: string,
  ignoreLoanId?: Id<"loans">,
): Promise<boolean> {
  const approved = await ctx.db
    .query("loans")
    .withIndex("by_tool_status", (q) => q.eq("toolId", toolId).eq("status", "approved"))
    .take(MAX_APPROVED_PER_TOOL);
  return approved.some(
    (loan) => loan._id !== ignoreLoanId && rangesOverlap(startDate, endDate, loan.startDate, loan.endDate),
  );
}

export const requestBorrow = mutation({
  args: { toolId: v.id("tools"), startDate: v.string(), endDate: v.string() },
  handler: async (ctx, { toolId, startDate, endDate }) => {
    const viewer = await requireUser(ctx);
    validateLoanDates(startDate, endDate, todayUtc());

    const tool = await ctx.db.get("tools", toolId);
    if (!tool || tool.status !== "active") fail("NOT_FOUND", "This tool is no longer listed.");
    if (tool.ownerId === viewer._id) fail("FORBIDDEN", "You cannot borrow your own tool.");

    // Rolling 24 h cap counted on creation time, so request/cancel loops cannot flood a lender with e-mails.
    const recent = await ctx.db
      .query("loans")
      .withIndex("by_borrower", (q) => q.eq("borrowerId", viewer._id).gt("_creationTime", Date.now() - DAY_MS))
      .take(LIMITS.maxRequestsPerDay);
    if (recent.length >= LIMITS.maxRequestsPerDay) {
      fail("LIMIT_REACHED", `You can send at most ${LIMITS.maxRequestsPerDay} requests per day. Please try again later.`);
    }

    const open = await ctx.db
      .query("loans")
      .withIndex("by_borrower_status", (q) => q.eq("borrowerId", viewer._id).eq("status", "requested"))
      .take(LIMITS.maxOpenRequestsPerUser);
    if (open.length >= LIMITS.maxOpenRequestsPerUser) {
      fail("LIMIT_REACHED", `You can have at most ${LIMITS.maxOpenRequestsPerUser} open requests.`);
    }
    if (open.some((loan) => loan.toolId === toolId && rangesOverlap(startDate, endDate, loan.startDate, loan.endDate))) {
      fail("CONFLICT", "You already requested this tool for overlapping dates.");
    }
    if (await hasApprovedOverlap(ctx, toolId, startDate, endDate)) {
      fail("CONFLICT", "This tool is already booked for some of those dates.");
    }

    const loanId = await ctx.db.insert("loans", {
      toolId,
      ownerId: tool.ownerId,
      borrowerId: viewer._id,
      startDate,
      endDate,
      status: "requested",
    });
    await enqueueNotification(ctx, loanId, "request_created");
    return loanId;
  },
});

async function requireLoan(ctx: MutationCtx, loanId: Id<"loans">): Promise<Doc<"loans">> {
  const loan = await ctx.db.get("loans", loanId);
  if (!loan) fail("NOT_FOUND", "This request no longer exists.");
  return loan;
}

export const cancelRequest = mutation({
  args: { loanId: v.id("loans") },
  handler: async (ctx, { loanId }) => {
    const viewer = await requireUser(ctx);
    const loan = await requireLoan(ctx, loanId);
    if (loan.borrowerId !== viewer._id) fail("FORBIDDEN", "You can only cancel your own requests.");
    if (loan.status !== "requested") fail("CONFLICT", "Only pending requests can be cancelled.");
    await ctx.db.patch("loans", loanId, { status: "cancelled", decidedAt: Date.now() });
    await enqueueNotification(ctx, loanId, "request_cancelled");
  },
});

export const decide = mutation({
  args: { loanId: v.id("loans"), decision: v.union(v.literal("approve"), v.literal("decline")) },
  handler: async (ctx, { loanId, decision }) => {
    const viewer = await requireUser(ctx);
    const loan = await requireLoan(ctx, loanId);
    if (loan.ownerId !== viewer._id) fail("FORBIDDEN", "You can only answer requests for your own tools.");
    if (loan.status !== "requested") fail("CONFLICT", "This request has already been answered.");

    if (decision === "decline") {
      await ctx.db.patch("loans", loanId, { status: "declined", decidedAt: Date.now() });
      await enqueueNotification(ctx, loanId, "request_declined");
      return;
    }

    const tool = await ctx.db.get("tools", loan.toolId);
    if (!tool || tool.status !== "active") fail("CONFLICT", "This tool is no longer listed.");
    if (loan.startDate < todayUtc()) fail("CONFLICT", "This request has expired: its start date has passed.");
    if (await hasApprovedOverlap(ctx, loan.toolId, loan.startDate, loan.endDate, loanId)) {
      fail("CONFLICT", "You already approved another loan for overlapping dates.");
    }
    await ctx.db.patch("loans", loanId, { status: "approved", decidedAt: Date.now() });
    await enqueueNotification(ctx, loanId, "request_approved");
  },
});

export const markReturned = mutation({
  args: { loanId: v.id("loans") },
  handler: async (ctx, { loanId }) => {
    const viewer = await requireUser(ctx);
    const loan = await requireLoan(ctx, loanId);
    if (loan.ownerId !== viewer._id) fail("FORBIDDEN", "Only the lender can mark a loan as returned.");
    if (loan.status !== "approved") fail("CONFLICT", "Only approved loans can be marked as returned.");
    await ctx.db.patch("loans", loanId, { status: "returned", returnedAt: Date.now() });
    await enqueueNotification(ctx, loanId, "loan_returned");
  },
});

/** Requests expired per cron run; the cron reschedules itself while a full batch comes back. */
const EXPIRY_BATCH_SIZE = 100;

/**
 * A request nobody answered before its start date can no longer be approved, so it is closed
 * as "expired" and the borrower is told, instead of staying "requested" forever.
 * Idempotent: only rows still "requested" are touched, so a second run changes nothing.
 */
export const expireStaleRequests = internalMutation({
  args: { today: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const today = args.today ? requireDateArg(args.today) : todayUtc();
    const stale = await ctx.db
      .query("loans")
      .withIndex("by_status_startDate", (q) => q.eq("status", "requested").lt("startDate", today))
      .take(EXPIRY_BATCH_SIZE);
    for (const loan of stale) {
      await ctx.db.patch("loans", loan._id, { status: "expired", decidedAt: Date.now() });
      await enqueueNotification(ctx, loan._id, "request_expired");
    }
    if (stale.length === EXPIRY_BATCH_SIZE) {
      await ctx.scheduler.runAfter(0, internal.loans.expireStaleRequests, { today });
    }
    return { expired: stale.length };
  },
});

const HISTORY_LIMIT = 100;

export const myRequests = query({
  args: { today: v.string() },
  handler: async (ctx, args) => {
    const viewer = await requireUser(ctx);
    const today = requireDateArg(args.today);
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_borrower", (q) => q.eq("borrowerId", viewer._id))
      .order("desc")
      .take(HISTORY_LIMIT);
    return await Promise.all(loans.map((loan) => describeLoan(ctx, loan, today)));
  },
});

export const incomingRequests = query({
  args: { today: v.string() },
  handler: async (ctx, args) => {
    const viewer = await requireUser(ctx);
    const today = requireDateArg(args.today);
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_owner", (q) => q.eq("ownerId", viewer._id))
      .order("desc")
      .take(HISTORY_LIMIT);
    return await Promise.all(loans.map((loan) => describeLoan(ctx, loan, today)));
  },
});
