/**
 * Transactional outbox for notifications.
 *
 * Mutations never call external services. Instead, in the SAME transaction as
 * the state change, we:
 *   1. insert a notificationOutbox row (delivery state machine),
 *   2. insert an automationActivity row (user-visible history),
 *   3. schedule an internal action to deliver it.
 * If the mutation rolls back, none of these happen; if it commits, the event
 * is durably recorded even if delivery later fails (and is retried).
 */
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { notificationKey, type NotificationEventType } from "./domain";

type LoanEvent = Exclude<NotificationEventType, "overdue_reminder">;

export async function enqueueLoanNotification(
  ctx: MutationCtx,
  args: {
    eventType: LoanEvent;
    loan: Pick<Doc<"loans">, "_id" | "startDate" | "endDate">;
    toolName: string;
    recipientId: Id<"users">;
  },
): Promise<{ eventId: string; created: boolean }> {
  // Each event type happens at most once per loan, so this key is stable
  // and doubles as the idempotency key for delivery and n8n write-backs.
  const eventId = notificationKey(args.eventType, args.loan._id);

  const existing = await ctx.db
    .query("notificationOutbox")
    .withIndex("by_eventId", (q) => q.eq("eventId", eventId))
    .unique();
  if (existing) return { eventId, created: false };

  const now = Date.now();
  await ctx.db.insert("notificationOutbox", {
    eventId,
    eventType: args.eventType,
    loanId: args.loan._id,
    recipientId: args.recipientId,
    payload: {
      toolName: args.toolName,
      startDate: args.loan.startDate,
      endDate: args.loan.endDate,
    },
    deliveryStatus: "pending",
    attemptCount: 0,
    createdAt: now,
    nextAttemptAt: now,
  });
  await ctx.db.insert("automationActivity", {
    loanId: args.loan._id,
    eventType: args.eventType,
    recipientId: args.recipientId,
    status: "pending",
    provider: "n8n",
    idempotencyKey: eventId,
    createdAt: now,
  });
  await ctx.scheduler.runAfter(0, internal.notifications.deliver, { eventId });
  return { eventId, created: true };
}
