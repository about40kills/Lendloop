import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
// Explicit literal unions keep Convex's inferred types precise. A unit test
// (tests/unit/schema-validators.test.ts) asserts they match ./lib/domain.ts.
export const roleValidator = v.union(v.literal("user"), v.literal("admin"));

export const categoryValidator = v.union(
  v.literal("Power Tools"),
  v.literal("Garden"),
  v.literal("Kitchen"),
  v.literal("Camping"),
  v.literal("Automotive"),
  v.literal("Cleaning"),
  v.literal("Other"),
);

export const conditionValidator = v.union(
  v.literal("New"),
  v.literal("Like New"),
  v.literal("Good"),
  v.literal("Fair"),
  v.literal("Worn"),
);

export const availabilityValidator = v.union(
  v.literal("available"),
  v.literal("unavailable"),
  v.literal("removed"),
);

export const loanStatusValidator = v.union(
  v.literal("pending"),
  v.literal("approved"),
  v.literal("declined"),
  v.literal("returned"),
  v.literal("cancelled"),
);

export const eventTypeValidator = v.union(
  v.literal("borrow_request_created"),
  v.literal("borrow_request_approved"),
  v.literal("borrow_request_declined"),
  v.literal("loan_returned"),
  v.literal("overdue_reminder"),
);

export const deliveryStatusValidator = v.union(
  v.literal("pending"),
  v.literal("sending"),
  v.literal("delivered"),
  v.literal("failed"),
  v.literal("dead"),
);

export const activityStatusValidator = v.union(
  v.literal("pending"),
  v.literal("sent"),
  v.literal("failed"),
  v.literal("recorded"),
);

export default defineSchema({
  users: defineTable({
    clerkId: v.string(),
    name: v.string(),
    email: v.string(),
    role: roleValidator,
    isTrustedLender: v.boolean(),
    /** Marks development seed data so it is never confused with real users. */
    isSample: v.optional(v.boolean()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_clerkId", ["clerkId"])
    .index("by_email", ["email"])
    .index("by_role", ["role"]),

  tools: defineTable({
    name: v.string(),
    category: categoryValidator,
    condition: conditionValidator,
    description: v.string(),
    ownerId: v.id("users"),
    availabilityStatus: availabilityValidator,
    isSample: v.optional(v.boolean()),
    removedReason: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_owner", ["ownerId"])
    .index("by_status", ["availabilityStatus"])
    .index("by_status_category", ["availabilityStatus", "category"]),

  loans: defineTable({
    toolId: v.id("tools"),
    ownerId: v.id("users"),
    borrowerId: v.id("users"),
    /** Inclusive calendar dates, YYYY-MM-DD (UTC). */
    startDate: v.string(),
    endDate: v.string(),
    status: loanStatusValidator,
    requestedAt: v.number(),
    approvedAt: v.optional(v.number()),
    declinedAt: v.optional(v.number()),
    cancelledAt: v.optional(v.number()),
    /** Borrower says "I've handed it back"; owner must still confirm. */
    returnRequestedAt: v.optional(v.number()),
    returnedAt: v.optional(v.number()),
    updatedAt: v.number(),
  })
    .index("by_tool_status", ["toolId", "status"])
    .index("by_borrower", ["borrowerId"])
    .index("by_owner", ["ownerId"])
    .index("by_status", ["status"])
    .index("by_status_endDate", ["status", "endDate"]),

  automationActivity: defineTable({
    loanId: v.id("loans"),
    eventType: eventTypeValidator,
    recipientId: v.id("users"),
    status: activityStatusValidator,
    provider: v.string(),
    idempotencyKey: v.string(),
    createdAt: v.number(),
    sentAt: v.optional(v.number()),
    errorMessage: v.optional(v.string()),
  })
    .index("by_idempotencyKey", ["idempotencyKey"])
    .index("by_loan", ["loanId"]),

  notificationOutbox: defineTable({
    eventId: v.string(),
    eventType: eventTypeValidator,
    loanId: v.id("loans"),
    recipientId: v.id("users"),
    /** IDs and non-personal fields only. Contact details are resolved at send time. */
    payload: v.object({
      toolName: v.string(),
      startDate: v.string(),
      endDate: v.string(),
    }),
    deliveryStatus: deliveryStatusValidator,
    attemptCount: v.number(),
    createdAt: v.number(),
    lastAttemptAt: v.optional(v.number()),
    nextAttemptAt: v.optional(v.number()),
    lastError: v.optional(v.string()),
  })
    .index("by_eventId", ["eventId"])
    .index("by_status_nextAttempt", ["deliveryStatus", "nextAttemptAt"])
    .index("by_loan", ["loanId"]),

  adminAuditLog: defineTable({
    actorId: v.id("users"),
    action: v.union(
      v.literal("remove_listing"),
      v.literal("set_trusted_lender"),
      v.literal("set_role"),
      v.literal("retry_notification"),
    ),
    targetType: v.union(v.literal("tool"), v.literal("user"), v.literal("outbox")),
    targetId: v.string(),
    details: v.optional(v.string()),
    createdAt: v.number(),
  }).index("by_createdAt", ["createdAt"]),

  /** Replay protection for inbound server-to-server requests from n8n. */
  webhookReceipts: defineTable({
    requestId: v.string(),
    receivedAt: v.number(),
  })
    .index("by_requestId", ["requestId"])
    .index("by_receivedAt", ["receivedAt"]),

  /** Failures reported by the n8n error-handler workflow. */
  workflowErrors: defineTable({
    workflowName: v.string(),
    executionId: v.optional(v.string()),
    errorSummary: v.string(),
    failedAt: v.string(),
    receivedAt: v.number(),
    resolved: v.boolean(),
  }).index("by_receivedAt", ["receivedAt"]),
});
