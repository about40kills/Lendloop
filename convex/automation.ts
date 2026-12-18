/**
 * Internal functions backing the n8n HTTP endpoints (see http.ts).
 * None of these are callable by browsers; http.ts authenticates every
 * request (HMAC + timestamp + one-time requestId) before calling them.
 */
import { v } from "convex/values";
import { internalMutation, internalQuery } from "./_generated/server";
import {
  daysOverdue,
  MAX_REMINDERS,
  overdueReminderKey,
  reminderPeriod,
} from "./lib/domain";
import { firstName, sanitizeError } from "./lib/format";

/** How long request IDs are remembered for replay protection. */
export const RECEIPT_TTL_MS = 24 * 60 * 60 * 1000;

/**
 * Records a one-time request ID. Returns false if it was seen before
 * (a replay or a duplicate delivery), in which case the caller must stop.
 */
export const registerRequest = internalMutation({
  args: { requestId: v.string() },
  handler: async (ctx, { requestId }) => {
    const seen = await ctx.db
      .query("webhookReceipts")
      .withIndex("by_requestId", (q) => q.eq("requestId", requestId))
      .first();
    if (seen) return false;
    await ctx.db.insert("webhookReceipts", { requestId, receivedAt: Date.now() });
    return true;
  },
});

export const pruneReceipts = internalMutation({
  args: {},
  handler: async (ctx) => {
    const cutoff = Date.now() - RECEIPT_TTL_MS;
    const old = await ctx.db
      .query("webhookReceipts")
      .withIndex("by_receivedAt", (q) => q.lt("receivedAt", cutoff))
      .take(500);
    for (const receipt of old) await ctx.db.delete("webhookReceipts", receipt._id);
    return { deleted: old.length };
  },
});

/**
 * Overdue loans that are due a reminder in their CURRENT reminder period and
 * have not already been sent one for that period. Returns only what the
 * reminder email needs.
 */
export const overdueLoansDue = internalQuery({
  args: { today: v.string(), now: v.number() },
  handler: async (ctx, { today, now }) => {
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_status_endDate", (q) => q.eq("status", "approved").lt("endDate", today))
      .take(500);

    const due = [];
    for (const loan of loans) {
      const overdue = daysOverdue(loan.endDate, now);
      const period = reminderPeriod(overdue);
      if (period === null || period >= MAX_REMINDERS) continue;
      const idempotencyKey = overdueReminderKey(loan._id, period);
      const existing = await ctx.db
        .query("automationActivity")
        .withIndex("by_idempotencyKey", (q) => q.eq("idempotencyKey", idempotencyKey))
        .unique();
      if (existing?.status === "sent") continue;

      const [borrower, tool] = await Promise.all([
        ctx.db.get("users", loan.borrowerId),
        ctx.db.get("tools", loan.toolId),
      ]);
      if (!borrower?.email) continue;
      due.push({
        loanId: loan._id,
        period,
        idempotencyKey,
        daysOverdue: overdue,
        endDate: loan.endDate,
        toolName: tool?.name ?? "the tool",
        borrower: { firstName: firstName(borrower.name), email: borrower.email },
      });
    }
    return due;
  },
});

/**
 * Idempotent write-back of a reminder attempt. The idempotency key must be
 * the one Convex itself would compute, so n8n cannot invent arbitrary keys.
 */
export const recordReminderResult = internalMutation({
  args: {
    loanId: v.string(),
    period: v.number(),
    idempotencyKey: v.string(),
    status: v.union(v.literal("sent"), v.literal("failed")),
    provider: v.string(),
    errorMessage: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const loanId = ctx.db.normalizeId("loans", args.loanId);
    if (!loanId) return { ok: false as const, error: "unknown_loan" };
    const loan = await ctx.db.get("loans", loanId);
    if (!loan) return { ok: false as const, error: "unknown_loan" };
    if (args.idempotencyKey !== overdueReminderKey(loanId, args.period)) {
      return { ok: false as const, error: "key_mismatch" };
    }

    const now = Date.now();
    const existing = await ctx.db
      .query("automationActivity")
      .withIndex("by_idempotencyKey", (q) => q.eq("idempotencyKey", args.idempotencyKey))
      .unique();

    if (existing?.status === "sent") {
      // Already recorded as sent: a retry or duplicate execution. No-op.
      return { ok: true as const, duplicate: true };
    }
    const fields = {
      status: args.status,
      provider: args.provider.slice(0, 40),
      sentAt: args.status === "sent" ? now : undefined,
      errorMessage: args.errorMessage ? sanitizeError(args.errorMessage) : undefined,
    };
    if (existing) {
      await ctx.db.patch("automationActivity", existing._id, fields);
    } else {
      await ctx.db.insert("automationActivity", {
        loanId,
        eventType: "overdue_reminder",
        recipientId: loan.borrowerId,
        idempotencyKey: args.idempotencyKey,
        createdAt: now,
        ...fields,
      });
    }
    return { ok: true as const, duplicate: false };
  },
});

export const recordWorkflowError = internalMutation({
  args: {
    workflowName: v.string(),
    executionId: v.optional(v.string()),
    errorSummary: v.string(),
    failedAt: v.string(),
  },
  handler: async (ctx, args) => {
    await ctx.db.insert("workflowErrors", {
      workflowName: args.workflowName.slice(0, 200),
      executionId: args.executionId?.slice(0, 100),
      errorSummary: sanitizeError(args.errorSummary),
      failedAt: args.failedAt.slice(0, 40),
      receivedAt: Date.now(),
      resolved: false,
    });
    return null;
  },
});
