import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { env, internalAction, internalMutation, internalQuery, type MutationCtx } from "./_generated/server";
import { NOTIFICATION_MAX_ATTEMPTS } from "./lib/constants";
import { ENDPOINTS, IDEMPOTENCY_HEADER, SIGNATURE_HEADER, TIMESTAMP_HEADER, assertSecret, signBody } from "./lib/hmac";
import { firstName } from "./lib/validation";

type NotificationEvent =
  | "request_created"
  | "request_cancelled"
  | "request_approved"
  | "request_declined"
  | "loan_returned"
  | "request_expired";

const RECIPIENT_BY_EVENT: Record<NotificationEvent, "owner" | "borrower"> = {
  request_created: "owner",
  request_cancelled: "owner",
  request_approved: "borrower",
  request_declined: "borrower",
  loan_returned: "borrower",
  request_expired: "borrower",
};

const EVENT_LABELS: Record<NotificationEvent, string> = {
  request_created: "New request notification",
  request_cancelled: "Cancellation notification",
  request_approved: "Approval notification",
  request_declined: "Decline notification",
  loan_returned: "Return confirmation",
  request_expired: "Expiry notification",
};

const DELIVERY_TIMEOUT_MS = 10_000;

/** Exponential backoff: 30 s, 1 min, 2 min, 4 min. */
export function retryDelayMs(attempt: number): number {
  return 30_000 * 2 ** (attempt - 1);
}

/**
 * Called inside the mutation that changes the loan: the outbox row commits atomically with
 * the status change, so a notification is never lost or sent for a rolled-back change.
 */
export async function enqueueNotification(
  ctx: MutationCtx,
  loanId: Id<"loans">,
  event: NotificationEvent,
): Promise<void> {
  const notificationId = await ctx.db.insert("notifications", {
    loanId,
    event,
    recipient: RECIPIENT_BY_EVENT[event],
    status: "pending",
    attempts: 0,
  });
  await ctx.scheduler.runAfter(0, internal.notifications.deliver, { notificationId });
}

/** Builds the minimal payload n8n needs: first name, e-mail, tool and dates. Nothing else. */
export const getDeliveryPayload = internalQuery({
  args: { notificationId: v.id("notifications") },
  handler: async (ctx, { notificationId }) => {
    const notification = await ctx.db.get("notifications", notificationId);
    if (!notification || notification.status !== "pending") return null;
    const loan = await ctx.db.get("loans", notification.loanId);
    if (!loan) return null;
    const [tool, recipient] = await Promise.all([
      ctx.db.get("tools", loan.toolId),
      ctx.db.get("users", notification.recipient === "owner" ? loan.ownerId : loan.borrowerId),
    ]);
    if (!tool || !recipient) return null;
    return {
      idempotencyKey: notificationId as string,
      event: notification.event,
      loanId: loan._id as string,
      loanStatus: loan.status,
      toolName: tool.name,
      startDate: loan.startDate,
      endDate: loan.endDate,
      recipient: {
        role: notification.recipient,
        firstName: firstName(recipient.name),
        email: recipient.email ?? null,
      },
    };
  },
});

export const deliver = internalAction({
  args: { notificationId: v.id("notifications") },
  handler: async (ctx, { notificationId }) => {
    const payload = await ctx.runQuery(internal.notifications.getDeliveryPayload, { notificationId });
    if (!payload) return;

    let ok = false;
    let error: string | undefined;
    try {
      const url = env.N8N_REQUEST_WEBHOOK_URL;
      if (!url) throw new Error("N8N_REQUEST_WEBHOOK_URL is not configured.");
      const secret = assertSecret(env.CONVEX_TO_N8N_SECRET, "CONVEX_TO_N8N_SECRET");

      const body = JSON.stringify(payload);
      const timestamp = String(Date.now());
      const response = await fetch(url, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          [TIMESTAMP_HEADER]: timestamp,
          [SIGNATURE_HEADER]: await signBody(secret, timestamp, ENDPOINTS.loanEvents, body),
          [IDEMPOTENCY_HEADER]: payload.idempotencyKey,
        },
        body,
        signal: AbortSignal.timeout(DELIVERY_TIMEOUT_MS),
      });
      ok = response.ok;
      if (!ok) error = `n8n answered HTTP ${response.status}`;
    } catch (caught) {
      error = caught instanceof Error ? caught.message : "Unknown delivery error";
    }

    await ctx.runMutation(internal.notifications.recordAttempt, {
      notificationId,
      ok,
      error: error?.slice(0, 300),
    });
  },
});

export const recordAttempt = internalMutation({
  args: {
    notificationId: v.id("notifications"),
    ok: v.boolean(),
    error: v.optional(v.string()),
  },
  handler: async (ctx, { notificationId, ok, error }) => {
    const notification = await ctx.db.get("notifications", notificationId);
    if (!notification || notification.status !== "pending") return;

    const attempts = notification.attempts + 1;
    const label = EVENT_LABELS[notification.event];

    if (ok) {
      await ctx.db.patch("notifications", notificationId, { status: "delivered", attempts, deliveredAt: Date.now() });
      await ctx.db.insert("automationEvents", {
        loanId: notification.loanId,
        kind: "notification",
        status: "sent",
        detail: `${label} sent to the ${notification.recipient}`,
        idempotencyKey: `notification:${notificationId}`,
        at: Date.now(),
      });
      return;
    }

    if (attempts < NOTIFICATION_MAX_ATTEMPTS) {
      await ctx.db.patch("notifications", notificationId, { attempts, lastError: error });
      await ctx.scheduler.runAfter(retryDelayMs(attempts), internal.notifications.deliver, {
        notificationId,
      });
      return;
    }

    // Out of retries: fail loudly (admin view + loan activity), never silently.
    console.error(`Notification ${notificationId} failed after ${attempts} attempts: ${error}`);
    await ctx.db.patch("notifications", notificationId, { status: "failed", attempts, lastError: error });
    await ctx.db.insert("automationEvents", {
      loanId: notification.loanId,
      kind: "notification",
      status: "failed",
      detail: `${label} could not be delivered`,
      idempotencyKey: `notification:${notificationId}`,
      at: Date.now(),
    });
  },
});
