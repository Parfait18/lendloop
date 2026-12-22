import { paginationOptsValidator } from "convex/server";
import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query, type MutationCtx } from "./_generated/server";
import { requireUser } from "./lib/auth";
import { LIMITS } from "./lib/constants";
import { fail } from "./lib/errors";
import { MAX_APPROVED_PER_TOOL, currentLoan } from "./lib/loanViews";
import { cleanText, requireDateArg, todayUtc } from "./lib/validation";
import { categoryValidator, conditionValidator } from "./lib/validators";
import { enqueueNotification } from "./notifications";

/** Public page: available tools, name and category only. No owner details, no auth needed. */
export const listPublic = query({
  args: { today: v.string() },
  handler: async (ctx, args) => {
    const today = requireDateArg(args.today);
    const tools = await ctx.db
      .query("tools")
      .withIndex("by_status", (q) => q.eq("status", "active"))
      .order("desc")
      .take(LIMITS.publicListSize * 2);
    const result: { _id: Id<"tools">; name: string; category: Doc<"tools">["category"] }[] = [];
    for (const tool of tools) {
      if (result.length >= LIMITS.publicListSize) break;
      if (await currentLoan(ctx, tool._id, today)) continue;
      result.push({ _id: tool._id, name: tool.name, category: tool.category });
    }
    return result;
  },
});

/** Signed-in catalogue with availability, filterable by category, paginated. */
export const list = query({
  args: {
    today: v.string(),
    category: v.optional(categoryValidator),
    paginationOpts: paginationOptsValidator,
  },
  handler: async (ctx, { category, paginationOpts, ...args }) => {
    const viewer = await requireUser(ctx);
    const today = requireDateArg(args.today);
    const numItems = Math.min(paginationOpts.numItems, LIMITS.pageSizeMax);

    const base = category
      ? ctx.db
          .query("tools")
          .withIndex("by_status_category", (q) => q.eq("status", "active").eq("category", category))
      : ctx.db.query("tools").withIndex("by_status", (q) => q.eq("status", "active"));
    const result = await base.order("desc").paginate({ ...paginationOpts, numItems });

    const page = await Promise.all(
      result.page.map(async (tool) => {
        const [owner, loan] = await Promise.all([ctx.db.get("users", tool.ownerId), currentLoan(ctx, tool._id, today)]);
        return {
          _id: tool._id,
          name: tool.name,
          category: tool.category,
          condition: tool.condition,
          description: tool.description,
          ownerName: owner?.name ?? "Unknown",
          ownerIsTrusted: owner?.trustedLender ?? false,
          isMine: tool.ownerId === viewer._id,
          availability: loan ? ("on_loan" as const) : ("available" as const),
          availableAgainAfter: loan?.endDate ?? null,
          isOverdue: loan ? loan.endDate < today : false,
        };
      }),
    );
    return { ...result, page };
  },
});

export const myListings = query({
  args: { today: v.string() },
  handler: async (ctx, args) => {
    const viewer = await requireUser(ctx);
    const today = requireDateArg(args.today);
    const tools = await ctx.db
      .query("tools")
      .withIndex("by_owner_status", (q) => q.eq("ownerId", viewer._id).eq("status", "active"))
      .order("desc")
      .take(LIMITS.maxActiveListingsPerUser);
    return await Promise.all(
      tools.map(async (tool) => ({
        _id: tool._id,
        name: tool.name,
        category: tool.category,
        condition: tool.condition,
        description: tool.description,
        availability: (await currentLoan(ctx, tool._id, today)) ? ("on_loan" as const) : ("available" as const),
      })),
    );
  },
});

const toolFields = {
  name: v.string(),
  category: categoryValidator,
  condition: conditionValidator,
  description: v.string(),
};

function cleanToolInput(input: { name: string; description: string }) {
  return {
    name: cleanText(input.name, "Name", LIMITS.toolNameMax),
    description: cleanText(input.description, "Description", LIMITS.descriptionMax, { required: false, multiline: true }),
  };
}

export const create = mutation({
  args: toolFields,
  handler: async (ctx, args) => {
    const viewer = await requireUser(ctx);
    const active = await ctx.db
      .query("tools")
      .withIndex("by_owner_status", (q) => q.eq("ownerId", viewer._id).eq("status", "active"))
      .take(LIMITS.maxActiveListingsPerUser);
    if (active.length >= LIMITS.maxActiveListingsPerUser) {
      fail("LIMIT_REACHED", `You can list at most ${LIMITS.maxActiveListingsPerUser} tools.`);
    }
    return await ctx.db.insert("tools", {
      ownerId: viewer._id,
      ...cleanToolInput(args),
      category: args.category,
      condition: args.condition,
      status: "active",
    });
  },
});

/** Loads an active tool the viewer owns, or throws. Ownership is checked here, never in the UI. */
async function requireOwnTool(ctx: MutationCtx, toolId: Id<"tools">, viewerId: Id<"users">) {
  const tool = await ctx.db.get("tools", toolId);
  if (!tool || tool.status !== "active") fail("NOT_FOUND", "This tool no longer exists.");
  if (tool.ownerId !== viewerId) fail("FORBIDDEN", "You can only change your own listings.");
  return tool;
}

export const update = mutation({
  args: { toolId: v.id("tools"), ...toolFields },
  handler: async (ctx, { toolId, ...fields }) => {
    const viewer = await requireUser(ctx);
    await requireOwnTool(ctx, toolId, viewer._id);
    await ctx.db.patch("tools", toolId, {
      ...cleanToolInput(fields),
      category: fields.category,
      condition: fields.condition,
    });
  },
});

/**
 * Soft-deletes a listing and declines its open requests and upcoming loans (borrowers are notified).
 * Shared by the owner's delete and the admin's remove. An owner must close the current loan first;
 * an admin (moderation) can always remove: the loan in progress stays open so it can still be returned.
 */
export async function removeTool(
  ctx: MutationCtx,
  tool: Doc<"tools">,
  actorId: Id<"users">,
  options: { keepCurrentLoan?: boolean } = {},
) {
  const today = todayUtc();
  const inProgress = await currentLoan(ctx, tool._id, today);
  if (inProgress && !options.keepCurrentLoan) {
    fail("CONFLICT", "This tool is currently on loan. Mark it as returned first.");
  }
  const openRequests = await ctx.db
    .query("loans")
    .withIndex("by_tool_status", (q) => q.eq("toolId", tool._id).eq("status", "requested"))
    .take(MAX_APPROVED_PER_TOOL);
  const upcoming = await ctx.db
    .query("loans")
    .withIndex("by_tool_status", (q) => q.eq("toolId", tool._id).eq("status", "approved"))
    .take(MAX_APPROVED_PER_TOOL);
  for (const loan of [...openRequests, ...upcoming]) {
    if (loan._id === inProgress?._id) continue;
    await ctx.db.patch("loans", loan._id, { status: "declined", decidedAt: Date.now() });
    await enqueueNotification(ctx, loan._id, "request_declined");
  }
  await ctx.db.patch("tools", tool._id, { status: "removed", removedAt: Date.now(), removedBy: actorId });
}

export const remove = mutation({
  args: { toolId: v.id("tools") },
  handler: async (ctx, { toolId }) => {
    const viewer = await requireUser(ctx);
    const tool = await requireOwnTool(ctx, toolId, viewer._id);
    await removeTool(ctx, tool, viewer._id);
  },
});
