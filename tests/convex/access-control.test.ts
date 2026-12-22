import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { api, internal } from "../../convex/_generated/api";
import schema from "../../convex/schema";

const modules = import.meta.glob("../../convex/**/*.ts");

const ALICE = { subject: "alice", tokenIdentifier: "test|alice", name: "Alice Lender", email: "alice@example.com", emailVerified: true };
const BOB = { subject: "bob", tokenIdentifier: "test|bob", name: "Bob Borrower", email: "bob@example.com", emailVerified: true };
const ADMIN = { subject: "admin", tokenIdentifier: "test|admin", name: "Ada Admin", email: "admin@example.com", emailVerified: true };

function isoDate(offsetDays: number): string {
  return new Date(Date.now() + offsetDays * 86_400_000).toISOString().slice(0, 10);
}

async function setup() {
  const t = convexTest(schema, modules);
  const alice = t.withIdentity(ALICE);
  const bob = t.withIdentity(BOB);
  const admin = t.withIdentity(ADMIN);
  await alice.mutation(api.users.store, {});
  await bob.mutation(api.users.store, {});
  const adminId = await admin.mutation(api.users.store, {});
  await t.mutation(internal.admin.setRole, { userId: adminId, role: "admin" });
  const toolId = await alice.mutation(api.tools.create, {
    name: "Cordless drill",
    category: "power_tools",
    condition: "good",
    description: "18V",
  });
  return { t, alice, bob, admin, toolId };
}

describe("role-based access control (enforced in Convex functions)", () => {
  it("should reject anonymous callers on protected functions", async () => {
    const { t } = await setup();
    await expect(t.query(api.loans.myRequests, { today: isoDate(0) })).rejects.toThrow(/sign in/i);
  });

  it("should expose only name and category on the public list", async () => {
    const { t } = await setup();
    const tools = await t.query(api.tools.listPublic, { today: isoDate(0) });
    expect(tools).toHaveLength(1);
    expect(Object.keys(tools[0]!).sort()).toEqual(["_id", "category", "name"]);
  });

  it("should forbid editing or deleting another user's listing", async () => {
    const { bob, toolId } = await setup();
    await expect(
      bob.mutation(api.tools.update, { toolId, name: "Mine now", category: "garden", condition: "worn", description: "" }),
    ).rejects.toThrow(/own listings/);
    await expect(bob.mutation(api.tools.remove, { toolId })).rejects.toThrow(/own listings/);
  });

  it("should forbid borrowing your own tool", async () => {
    const { alice, toolId } = await setup();
    await expect(
      alice.mutation(api.loans.requestBorrow, { toolId, startDate: isoDate(1), endDate: isoDate(2) }),
    ).rejects.toThrow(/own tool/);
  });

  it("should let only the owner approve and mark returned", async () => {
    const { alice, bob, toolId } = await setup();
    const loanId = await bob.mutation(api.loans.requestBorrow, { toolId, startDate: isoDate(0), endDate: isoDate(2) });

    await expect(bob.mutation(api.loans.decide, { loanId, decision: "approve" })).rejects.toThrow(/your own tools/);
    await alice.mutation(api.loans.decide, { loanId, decision: "approve" });
    await expect(bob.mutation(api.loans.markReturned, { loanId })).rejects.toThrow(/Only the lender/);
    await alice.mutation(api.loans.markReturned, { loanId });

    const [loan] = await bob.query(api.loans.myRequests, { today: isoDate(0) });
    expect(loan?.status).toBe("returned");
  });

  it("should refuse to approve overlapping loans for the same tool", async () => {
    const { t, alice, bob, toolId } = await setup();
    const carol = t.withIdentity({ subject: "carol", tokenIdentifier: "test|carol", name: "Carol", email: "c@example.com", emailVerified: true });
    await carol.mutation(api.users.store, {});

    const first = await bob.mutation(api.loans.requestBorrow, { toolId, startDate: isoDate(1), endDate: isoDate(3) });
    const second = await carol.mutation(api.loans.requestBorrow, { toolId, startDate: isoDate(2), endDate: isoDate(4) });
    await alice.mutation(api.loans.decide, { loanId: first, decision: "approve" });
    await expect(alice.mutation(api.loans.decide, { loanId: second, decision: "approve" })).rejects.toThrow(/overlapping/);
  });

  it("should reserve admin functions for admins", async () => {
    const { bob, admin, toolId } = await setup();
    await expect(bob.query(api.admin.listLenders, {})).rejects.toThrow(/administrators/);
    await expect(bob.mutation(api.admin.removeListing, { toolId })).rejects.toThrow(/administrators/);

    const lenders = await admin.query(api.admin.listLenders, {});
    const alice = lenders.find((u) => u.name === "Alice Lender")!;
    await admin.mutation(api.admin.setTrustedLender, { userId: alice._id, trusted: true });
    await admin.mutation(api.admin.removeListing, { toolId });
    expect(await bob.query(api.tools.listPublic, { today: isoDate(0) })).toHaveLength(0);
  });

  it("should never let a client promote itself (users.store ignores roles)", async () => {
    const { bob } = await setup();
    await bob.mutation(api.users.store, {});
    expect((await bob.query(api.users.me, {}))?.role).toBe("user");
  });
});

describe("n8n write-backs", () => {
  it("should record an overdue reminder once even if n8n retries", async () => {
    const { t, alice, bob, toolId } = await setup();
    const loanId = await bob.mutation(api.loans.requestBorrow, { toolId, startDate: isoDate(0), endDate: isoDate(1) });
    await alice.mutation(api.loans.decide, { loanId, decision: "approve" });

    const reminderKey = `${loanId}:${isoDate(0)}`;
    const args = { loanId, reminderKey, status: "sent" as const };
    expect(await t.mutation(internal.automation.recordReminder, args)).toEqual({ ok: true, duplicate: false });
    expect(await t.mutation(internal.automation.recordReminder, args)).toEqual({ ok: true, duplicate: true });

    const [loan] = await bob.query(api.loans.myRequests, { today: isoDate(0) });
    expect(loan?.events.filter((e) => e.detail === "Overdue reminder sent")).toHaveLength(1);
  });

  it("should reject a reminder key that does not belong to the loan", async () => {
    const { t, alice, bob, toolId } = await setup();
    const loanId = await bob.mutation(api.loans.requestBorrow, { toolId, startDate: isoDate(0), endDate: isoDate(1) });
    await alice.mutation(api.loans.decide, { loanId, decision: "approve" });
    const result = await t.mutation(internal.automation.recordReminder, {
      loanId,
      reminderKey: `someone-else:${isoDate(0)}`,
      status: "sent",
    });
    expect(result).toEqual({ ok: false, reason: "invalid_reminder_key" });
  });

  it("should list only overdue loans not yet reminded today", async () => {
    const { t, alice, bob, toolId } = await setup();
    const loanId = await bob.mutation(api.loans.requestBorrow, { toolId, startDate: isoDate(0), endDate: isoDate(1) });
    await alice.mutation(api.loans.decide, { loanId, decision: "approve" });

    const inTwoDays = isoDate(2);
    const overdue = await t.query(internal.automation.overdueLoans, { today: inTwoDays });
    expect(overdue).toHaveLength(1);
    expect(Object.keys(overdue[0]!).sort()).toEqual(
      ["borrowerEmail", "borrowerFirstName", "dueDate", "loanId", "reminderKey", "toolName"].sort(),
    );

    await t.mutation(internal.automation.recordReminder, {
      loanId,
      reminderKey: overdue[0]!.reminderKey,
      status: "sent",
    });
    expect(await t.query(internal.automation.overdueLoans, { today: inTwoDays })).toHaveLength(0);
  });

  it("should cap new requests per day even when they are cancelled", async () => {
    const { t, bob, toolId } = await setup();
    for (let i = 0; i < 20; i++) {
      const loanId = await bob.mutation(api.loans.requestBorrow, { toolId, startDate: isoDate(1), endDate: isoDate(1) });
      await bob.mutation(api.loans.cancelRequest, { loanId });
    }
    await expect(
      bob.mutation(api.loans.requestBorrow, { toolId, startDate: isoDate(1), endDate: isoDate(1) }),
    ).rejects.toThrow(/per day/);
    expect(t).toBeDefined();
  });

  it("should not store an unverified e-mail and refuse to make that account admin", async () => {
    const { t } = await setup();
    const mallory = t.withIdentity({ subject: "m", tokenIdentifier: "test|m", name: "Mallory", email: "admin@example.com", emailVerified: false });
    const malloryId = await mallory.mutation(api.users.store, {});
    const stored = await t.run(async (ctx) => await ctx.db.get("users", malloryId));
    expect(stored?.email).toBeUndefined();
    await expect(t.mutation(internal.admin.setRole, { userId: malloryId, role: "admin" })).rejects.toThrow(/verified e-mail/);
  });

  it("should let an admin remove a listing that is on loan while keeping the loan returnable", async () => {
    const { t, alice, bob, admin, toolId } = await setup();
    const loanId = await bob.mutation(api.loans.requestBorrow, { toolId, startDate: isoDate(0), endDate: isoDate(2) });
    await alice.mutation(api.loans.decide, { loanId, decision: "approve" });
    await expect(alice.mutation(api.tools.remove, { toolId })).rejects.toThrow(/on loan/);
    await admin.mutation(api.admin.removeListing, { toolId });
    const tool = await t.run(async (ctx) => await ctx.db.get("tools", toolId));
    expect(tool?.status).toBe("removed");
    await alice.mutation(api.loans.markReturned, { loanId });
    const [loan] = await bob.query(api.loans.myRequests, { today: isoDate(0) });
    expect(loan?.status).toBe("returned");
  });
});
