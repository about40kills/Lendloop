/**
 * Administrator functions. Every function starts with requireAdmin(ctx);
 * the UI hiding admin links is a convenience, not a control.
 * Every state-changing admin action is written to adminAuditLog.
 */
import { v } from "convex/values";
import { paginationOptsValidator } from "convex/server";
import { mutation, query, type MutationCtx } from "./_generated/server";
import type { Doc } from "./_generated/dataModel";
import { internal } from "./_generated/api";
import { requireAdmin } from "./lib/auth";
import { appError } from "./lib/errors";
import { removeTool } from "./lib/toolRemoval";
import { sanitizeText } from "./lib/validation";
import { availabilityValidator, loanStatusValidator } from "./schema";

/** Upper bound for admin counters. Beyond this, see PRODUCTION_READINESS.md. */
const COUNT_CAP = 5000;

async function audit(
  ctx: MutationCtx,
  actor: Doc<"users">,
  action: Doc<"adminAuditLog">["action"],
  targetType: Doc<"adminAuditLog">["targetType"],
  targetId: string,
  details?: string,
) {
  await ctx.db.insert("adminAuditLog", {
    actorId: actor._id,
    action,
    targetType,
    targetId,
    details,
    createdAt: Date.now(),
  });
}

// ---------------------------------------------------------------------------
// Queries
// ---------------------------------------------------------------------------

export const stats = query({
  args: { today: v.string() },
  handler: async (ctx, { today }) => {
    await requireAdmin(ctx);
    const [users, available, unavailable, approved, pending, failedOutbox, deadOutbox] =
      await Promise.all([
        ctx.db.query("users").take(COUNT_CAP),
        ctx.db
          .query("tools")
          .withIndex("by_status", (q) => q.eq("availabilityStatus", "available"))
          .take(COUNT_CAP),
        ctx.db
          .query("tools")
          .withIndex("by_status", (q) => q.eq("availabilityStatus", "unavailable"))
          .take(COUNT_CAP),
        ctx.db
          .query("loans")
          .withIndex("by_status", (q) => q.eq("status", "approved"))
          .take(COUNT_CAP),
        ctx.db
          .query("loans")
          .withIndex("by_status", (q) => q.eq("status", "pending"))
          .take(COUNT_CAP),
        ctx.db
          .query("notificationOutbox")
          .withIndex("by_status_nextAttempt", (q) => q.eq("deliveryStatus", "failed"))
          .take(COUNT_CAP),
        ctx.db
          .query("notificationOutbox")
          .withIndex("by_status_nextAttempt", (q) => q.eq("deliveryStatus", "dead"))
          .take(COUNT_CAP),
      ]);
    return {
      totalUsers: users.length,
      totalListings: available.length + unavailable.length,
      activeLoans: approved.length,
      pendingRequests: pending.length,
      overdueLoans: approved.filter((l) => l.endDate < today).length,
      failedNotifications: failedOutbox.length + deadOutbox.length,
      capped: users.length === COUNT_CAP || approved.length === COUNT_CAP,
    };
  },
});

export const listTools = query({
  args: {
    status: v.optional(availabilityValidator),
    paginationOpts: paginationOptsValidator,
  },
  handler: async (ctx, { status, paginationOpts }) => {
    await requireAdmin(ctx);
    const page = status
      ? await ctx.db
          .query("tools")
          .withIndex("by_status", (q) => q.eq("availabilityStatus", status))
          .order("desc")
          .paginate(paginationOpts)
      : await ctx.db.query("tools").order("desc").paginate(paginationOpts);
    const owners = await Promise.all(page.page.map((t) => ctx.db.get("users", t.ownerId)));
    return {
      ...page,
      page: page.page.map((tool, i) => ({
        _id: tool._id,
        name: tool.name,
        category: tool.category,
        condition: tool.condition,
        availabilityStatus: tool.availabilityStatus,
        removedReason: tool.removedReason,
        isSample: tool.isSample ?? false,
        createdAt: tool.createdAt,
        owner: owners[i]
          ? {
              _id: owners[i]._id,
              name: owners[i].name,
              email: owners[i].email,
              isTrustedLender: owners[i].isTrustedLender,
            }
          : null,
      })),
    };
  },
});

export const listLoans = query({
  args: {
    status: v.optional(loanStatusValidator),
    paginationOpts: paginationOptsValidator,
  },
  handler: async (ctx, { status, paginationOpts }) => {
    await requireAdmin(ctx);
    const page = status
      ? await ctx.db
          .query("loans")
          .withIndex("by_status", (q) => q.eq("status", status))
          .order("desc")
          .paginate(paginationOpts)
      : await ctx.db.query("loans").order("desc").paginate(paginationOpts);
    const rows = await Promise.all(
      page.page.map(async (loan) => {
        const [tool, owner, borrower] = await Promise.all([
          ctx.db.get("tools", loan.toolId),
          ctx.db.get("users", loan.ownerId),
          ctx.db.get("users", loan.borrowerId),
        ]);
        return {
          _id: loan._id,
          toolName: tool?.name ?? "Removed tool",
          ownerName: owner?.name ?? "Unknown",
          borrowerName: borrower?.name ?? "Unknown",
          startDate: loan.startDate,
          endDate: loan.endDate,
          status: loan.status,
          requestedAt: loan.requestedAt,
          approvedAt: loan.approvedAt,
          returnRequestedAt: loan.returnRequestedAt,
          returnedAt: loan.returnedAt,
        };
      }),
    );
    return { ...page, page: rows };
  },
});

export const listUsers = query({
  args: { paginationOpts: paginationOptsValidator },
  handler: async (ctx, { paginationOpts }) => {
    await requireAdmin(ctx);
    const page = await ctx.db.query("users").order("desc").paginate(paginationOpts);
    const rows = await Promise.all(
      page.page.map(async (user) => {
        const tools = await ctx.db
          .query("tools")
          .withIndex("by_owner", (q) => q.eq("ownerId", user._id))
          .take(200);
        return {
          _id: user._id,
          name: user.name,
          email: user.email,
          role: user.role,
          isTrustedLender: user.isTrustedLender,
          isSample: user.isSample ?? false,
          createdAt: user.createdAt,
          listingCount: tools.filter((t) => t.availabilityStatus !== "removed").length,
        };
      }),
    );
    return { ...page, page: rows };
  },
});

export const recentAuditLog = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const entries = await ctx.db
      .query("adminAuditLog")
      .withIndex("by_createdAt")
      .order("desc")
      .take(25);
    const actors = await Promise.all(entries.map((e) => ctx.db.get("users", e.actorId)));
    return entries.map((entry, i) => ({
      _id: entry._id,
      action: entry.action,
      targetType: entry.targetType,
      targetId: entry.targetId,
      details: entry.details,
      createdAt: entry.createdAt,
      actorName: actors[i]?.name ?? "Unknown",
    }));
  },
});

/** Failed/dead notifications and n8n workflow errors, for recovery. */
export const automationHealth = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const [failed, dead, errors] = await Promise.all([
      ctx.db
        .query("notificationOutbox")
        .withIndex("by_status_nextAttempt", (q) => q.eq("deliveryStatus", "failed"))
        .take(50),
      ctx.db
        .query("notificationOutbox")
        .withIndex("by_status_nextAttempt", (q) => q.eq("deliveryStatus", "dead"))
        .take(50),
      ctx.db.query("workflowErrors").withIndex("by_receivedAt").order("desc").take(25),
    ]);
    return {
      undelivered: [...dead, ...failed].map((e) => ({
        _id: e._id,
        eventId: e.eventId,
        eventType: e.eventType,
        loanId: e.loanId,
        deliveryStatus: e.deliveryStatus,
        attemptCount: e.attemptCount,
        lastAttemptAt: e.lastAttemptAt,
        nextAttemptAt: e.nextAttemptAt,
        lastError: e.lastError,
      })),
      workflowErrors: errors,
    };
  },
});

// ---------------------------------------------------------------------------
// Mutations
// ---------------------------------------------------------------------------

export const removeListing = mutation({
  args: { toolId: v.id("tools"), reason: v.string() },
  handler: async (ctx, { toolId, reason }) => {
    const admin = await requireAdmin(ctx);
    const cleanReason = sanitizeText(reason).slice(0, 300);
    if (cleanReason.length < 3) {
      throw appError("INVALID_INPUT", "Please give a short reason for removing this listing.");
    }
    const tool = await ctx.db.get("tools", toolId);
    if (!tool) throw appError("NOT_FOUND", "Tool not found.");
    if (tool.availabilityStatus === "removed") return { declinedRequests: 0 };
    const result = await removeTool(ctx, tool, { allowActiveLoan: true, reason: cleanReason });
    await audit(ctx, admin, "remove_listing", "tool", toolId, `${tool.name}: ${cleanReason}`);
    return result;
  },
});

export const setTrustedLender = mutation({
  args: { userId: v.id("users"), trusted: v.boolean() },
  handler: async (ctx, { userId, trusted }) => {
    const admin = await requireAdmin(ctx);
    const user = await ctx.db.get("users", userId);
    if (!user) throw appError("NOT_FOUND", "User not found.");
    if (user.isTrustedLender === trusted) return null;
    await ctx.db.patch("users", userId, { isTrustedLender: trusted, updatedAt: Date.now() });
    await audit(
      ctx,
      admin,
      "set_trusted_lender",
      "user",
      userId,
      `${user.name}: ${trusted ? "granted" : "revoked"}`,
    );
    return null;
  },
});

/** Manually re-queue an undelivered notification (manual recovery). */
export const retryNotification = mutation({
  args: { outboxId: v.id("notificationOutbox") },
  handler: async (ctx, { outboxId }) => {
    const admin = await requireAdmin(ctx);
    const event = await ctx.db.get("notificationOutbox", outboxId);
    if (!event) throw appError("NOT_FOUND", "Notification not found.");
    if (event.deliveryStatus === "delivered") return null;
    const now = Date.now();
    await ctx.db.patch("notificationOutbox", outboxId, {
      deliveryStatus: "pending",
      attemptCount: 0,
      nextAttemptAt: now,
    });
    await ctx.scheduler.runAfter(0, internal.notifications.deliver, { eventId: event.eventId });
    await audit(ctx, admin, "retry_notification", "outbox", outboxId, event.eventId);
    return null;
  },
});

export const markWorkflowErrorResolved = mutation({
  args: { errorId: v.id("workflowErrors") },
  handler: async (ctx, { errorId }) => {
    await requireAdmin(ctx);
    const error = await ctx.db.get("workflowErrors", errorId);
    if (!error) throw appError("NOT_FOUND", "Error record not found.");
    await ctx.db.patch("workflowErrors", errorId, { resolved: true });
    return null;
  },
});
