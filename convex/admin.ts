import { paginationOptsValidator } from "convex/server";
import { v } from "convex/values";
import { internalMutation, mutation, query, type MutationCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { requireAdmin } from "./lib/auth";
import { LIMITS } from "./lib/constants";
import { fail } from "./lib/errors";
import { describeLoan } from "./lib/loanViews";
import { requireDateArg } from "./lib/validation";
import { roleValidator } from "./lib/validators";
import { removeTool } from "./tools";

async function audit(ctx: MutationCtx, actorId: Id<"users">, action: string, targetId: string, detail?: string) {
  await ctx.db.insert("auditLog", { actorId, action, targetId, detail, at: Date.now() });
}

export const listLoans = query({
  args: { today: v.string(), paginationOpts: paginationOptsValidator },
  handler: async (ctx, { paginationOpts, ...args }) => {
    await requireAdmin(ctx);
    const today = requireDateArg(args.today);
    const numItems = Math.min(paginationOpts.numItems, LIMITS.pageSizeMax);
    const result = await ctx.db.query("loans").order("desc").paginate({ ...paginationOpts, numItems });
    return { ...result, page: await Promise.all(result.page.map((loan) => describeLoan(ctx, loan, today))) };
  },
});

export const listListings = query({
  args: { paginationOpts: paginationOptsValidator },
  handler: async (ctx, { paginationOpts }) => {
    await requireAdmin(ctx);
    const numItems = Math.min(paginationOpts.numItems, LIMITS.pageSizeMax);
    const result = await ctx.db
      .query("tools")
      .withIndex("by_status", (q) => q.eq("status", "active"))
      .order("desc")
      .paginate({ ...paginationOpts, numItems });
    const page = await Promise.all(
      result.page.map(async (tool) => {
        const owner = await ctx.db.get("users", tool.ownerId);
        return { _id: tool._id, name: tool.name, category: tool.category, ownerName: owner?.name ?? "Unknown" };
      }),
    );
    return { ...result, page };
  },
});

export const listLenders = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const users = await ctx.db.query("users").order("desc").take(200);
    return users.map((user) => ({
      _id: user._id,
      name: user.name,
      role: user.role,
      trustedLender: user.trustedLender,
    }));
  },
});

export const deliveryProblems = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const failed = await ctx.db
      .query("notifications")
      .withIndex("by_status", (q) => q.eq("status", "failed"))
      .order("desc")
      .take(20);
    const workflowErrors = await ctx.db.query("workflowErrors").order("desc").take(20);
    return {
      failedNotifications: failed.map((n) => ({
        _id: n._id,
        event: n.event,
        attempts: n.attempts,
        lastError: n.lastError ?? null,
        at: n._creationTime,
      })),
      workflowErrors: workflowErrors.map((e) => ({
        _id: e._id,
        workflowName: e.workflowName,
        nodeName: e.nodeName,
        message: e.message,
        at: e.at,
      })),
    };
  },
});

export const removeListing = mutation({
  args: { toolId: v.id("tools") },
  handler: async (ctx, { toolId }) => {
    const admin = await requireAdmin(ctx);
    const tool = await ctx.db.get("tools", toolId);
    if (!tool || tool.status !== "active") fail("NOT_FOUND", "This listing no longer exists.");
    await removeTool(ctx, tool, admin._id, { keepCurrentLoan: true });
    await audit(ctx, admin._id, "listing.remove", toolId, tool.name);
  },
});

export const setTrustedLender = mutation({
  args: { userId: v.id("users"), trusted: v.boolean() },
  handler: async (ctx, { userId, trusted }) => {
    const admin = await requireAdmin(ctx);
    const user = await ctx.db.get("users", userId);
    if (!user) fail("NOT_FOUND", "This user no longer exists.");
    await ctx.db.patch("users", userId, { trustedLender: trusted });
    await audit(ctx, admin._id, trusted ? "lender.trust" : "lender.untrust", userId);
  },
});

/**
 * Role changes are deliberately NOT exposed to clients. Run from a trusted terminal:
 *   npx convex data users                     # find your row (_id) after signing in once
 *   npx convex run admin:setRole '{"userId":"<_id>","role":"admin"}'
 * The target is the immutable user id, not an e-mail, and admin is only granted to an account
 * whose e-mail Clerk has verified.
 */
export const setRole = internalMutation({
  args: { userId: v.id("users"), role: roleValidator },
  handler: async (ctx, { userId, role }) => {
    const user = await ctx.db.get("users", userId);
    if (!user) throw new Error("No user with this id. Sign in once first.");
    if (role === "admin" && !user.email) {
      throw new Error("Admin requires a verified e-mail. Add email_verified to the Clerk session token and sign in again.");
    }
    await ctx.db.patch("users", userId, { role });
    await audit(ctx, userId, `role.${role}`, userId);
    return { userId, email: user.email ?? null, role };
  },
});
