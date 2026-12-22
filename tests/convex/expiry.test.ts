import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { api, internal } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import schema from "../../convex/schema";

const modules = import.meta.glob("../../convex/**/*.ts");

const ALICE = { subject: "alice", tokenIdentifier: "test|alice", name: "Alice Lender", email: "alice@example.com", emailVerified: true };
const BOB = { subject: "bob", tokenIdentifier: "test|bob", name: "Bob Borrower", email: "bob@example.com", emailVerified: true };

function isoDate(offsetDays: number): string {
  return new Date(Date.now() + offsetDays * 86_400_000).toISOString().slice(0, 10);
}

async function setup() {
  const t = convexTest(schema, modules);
  const alice = t.withIdentity(ALICE);
  const bob = t.withIdentity(BOB);
  await alice.mutation(api.users.store, {});
  const bobId = await bob.mutation(api.users.store, {});
  const toolId = await alice.mutation(api.tools.create, {
    name: "Ladder",
    category: "hand_tools",
    condition: "fair",
    description: "",
  });
  const future = await bob.mutation(api.loans.requestBorrow, { toolId, startDate: isoDate(2), endDate: isoDate(3) });
  // The API refuses past dates, so the stale request is written directly, as if it had aged.
  const stale = await t.run(async (ctx) => {
    const tool = await ctx.db.get("tools", toolId);
    return await ctx.db.insert("loans", {
      toolId,
      ownerId: tool!.ownerId,
      borrowerId: bobId as Id<"users">,
      startDate: isoDate(-2),
      endDate: isoDate(-1),
      status: "requested",
    });
  });
  return { t, alice, bob, future, stale };
}

async function loanStatus(t: ReturnType<typeof convexTest>, id: Id<"loans">) {
  return await t.run(async (ctx) => (await ctx.db.get("loans", id))?.status);
}

describe("stale request expiry", () => {
  it("should expire a request whose start date has passed and notify the borrower", async () => {
    const { t, stale } = await setup();
    const result = await t.mutation(internal.loans.expireStaleRequests, { today: isoDate(0) });
    expect(result.expired).toBe(1);
    expect(await loanStatus(t, stale)).toBe("expired");
    const notifications = await t.run(async (ctx) => await ctx.db.query("notifications").collect());
    expect(notifications.some((n) => n.loanId === stale && n.event === "request_expired" && n.recipient === "borrower")).toBe(true);
  });

  it("should leave requests that start in the future untouched", async () => {
    const { t, future } = await setup();
    await t.mutation(internal.loans.expireStaleRequests, { today: isoDate(0) });
    expect(await loanStatus(t, future)).toBe("requested");
  });

  it("should change nothing when run a second time", async () => {
    const { t } = await setup();
    await t.mutation(internal.loans.expireStaleRequests, { today: isoDate(0) });
    const second = await t.mutation(internal.loans.expireStaleRequests, { today: isoDate(0) });
    expect(second.expired).toBe(0);
  });

  it("should refuse to approve a request whose start date has passed", async () => {
    const { alice, stale } = await setup();
    await expect(alice.mutation(api.loans.decide, { loanId: stale, decision: "approve" })).rejects.toThrow(/expired/i);
  });
});
