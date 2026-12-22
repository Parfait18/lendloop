import { mutation, query } from "./_generated/server";
import { getViewer } from "./lib/auth";
import { fail } from "./lib/errors";
import { cleanText } from "./lib/validation";

/** Creates or refreshes the viewer's row from the verified Clerk identity. Never touches the role. */
export const store = mutation({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) fail("UNAUTHENTICATED", "Please sign in to continue.");

    const rawName = identity.name ?? identity.givenName ?? identity.nickname ?? "Neighbor";
    const name = cleanText(rawName, "Name", 80, { required: false }) || "Neighbor";
    // Only a verified address is stored: it is where notifications go, and admins are identified by it.
    const email = identity.emailVerified === true ? identity.email?.toLowerCase() : undefined;

    const existing = await ctx.db
      .query("users")
      .withIndex("by_token", (q) => q.eq("tokenIdentifier", identity.tokenIdentifier))
      .unique();

    if (existing) {
      if (existing.name !== name || existing.email !== email) {
        await ctx.db.patch("users", existing._id, { name, email });
      }
      return existing._id;
    }

    return await ctx.db.insert("users", {
      tokenIdentifier: identity.tokenIdentifier,
      name,
      email,
      role: "user",
      trustedLender: false,
    });
  },
});

export const me = query({
  args: {},
  handler: async (ctx) => {
    const viewer = await getViewer(ctx);
    if (!viewer) return null;
    return {
      _id: viewer._id,
      name: viewer.name,
      role: viewer.role,
      trustedLender: viewer.trustedLender,
    };
  },
});
