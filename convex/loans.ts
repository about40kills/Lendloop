/**
 * Borrowing lifecycle.
 *
 *   request (borrower) ──► pending ──approve (owner)──► approved ──confirmReturn (owner)──► returned
 *                             │                            │
 *                             ├─decline (owner)──► declined └─ markHandedBack (borrower): flag only
 *                             └─cancel (borrower)─► cancelled
 *
 * Every transition is validated by `canTransition` (lib/domain.ts) and every
 * caller's role is derived from the verified identity, never from arguments.
 */
import { v } from "convex/values";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import {
  requireAuthenticatedUser,
  requireLoanParticipant,
  getCurrentUser,
} from "./lib/auth";
import {
  canTransition,
  DATE_ERROR_MESSAGES,
  rangesOverlap,
  todayIso,
  validateLoanDates,
  type LoanActor,
  type LoanStatus,
} from "./lib/domain";
import { appError } from "./lib/errors";
import { enforceRateLimit } from "./lib/rateLimits";
import { enqueueLoanNotification } from "./lib/outbox";
import { firstName } from "./lib/format";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

async function approvedLoansFor(ctx: QueryCtx | MutationCtx, toolId: Id<"tools">) {
  return await ctx.db
    .query("loans")
    .withIndex("by_tool_status", (q) => q.eq("toolId", toolId).eq("status", "approved"))
    .take(500);
}

function assertTransition(from: LoanStatus, to: LoanStatus, actor: LoanActor) {
  if (!canTransition(from, to, actor)) {
    throw appError("CONFLICT", `This request can no longer be ${to} (it is ${from}).`);
  }
}

async function loadTool(ctx: MutationCtx, toolId: Id<"tools">) {
  const tool = await ctx.db.get("tools", toolId);
  if (!tool) throw appError("NOT_FOUND", "Tool not found.");
  return tool;
}

// ---------------------------------------------------------------------------
// Mutations
// ---------------------------------------------------------------------------

export const request = mutation({
  args: { toolId: v.id("tools"), startDate: v.string(), endDate: v.string() },
  returns: v.id("loans"),
  handler: async (ctx, { toolId, startDate, endDate }) => {
    const user = await requireAuthenticatedUser(ctx);
    await enforceRateLimit(ctx, "requestLoan", user._id);

    const dateError = validateLoanDates(startDate, endDate, Date.now());
    if (dateError) throw appError("INVALID_INPUT", DATE_ERROR_MESSAGES[dateError]);

    const tool = await ctx.db.get("tools", toolId);
    if (!tool || tool.availabilityStatus === "removed") {
      throw appError("NOT_FOUND", "Tool not found.");
    }
    if (tool.ownerId === user._id) {
      throw appError("INVALID_INPUT", "You can't borrow your own tool.");
    }
    if (tool.availabilityStatus !== "available") {
      throw appError("CONFLICT", "This tool is not currently available to borrow.");
    }

    const range = { startDate, endDate };
    const approved = await approvedLoansFor(ctx, toolId);
    if (approved.some((loan) => rangesOverlap(loan, range))) {
      throw appError("CONFLICT", "The tool is already booked for some of those dates.");
    }

    // One active request per borrower per tool for overlapping dates.
    const mine = await ctx.db
      .query("loans")
      .withIndex("by_tool_status", (q) => q.eq("toolId", toolId).eq("status", "pending"))
      .take(500);
    if (mine.some((loan) => loan.borrowerId === user._id && rangesOverlap(loan, range))) {
      throw appError("CONFLICT", "You already have a pending request for these dates.");
    }

    const now = Date.now();
    const loanId = await ctx.db.insert("loans", {
      toolId,
      ownerId: tool.ownerId,
      borrowerId: user._id,
      startDate,
      endDate,
      status: "pending",
      requestedAt: now,
      updatedAt: now,
    });
    await enqueueLoanNotification(ctx, {
      eventType: "borrow_request_created",
      loan: { _id: loanId, startDate, endDate },
      toolName: tool.name,
      recipientId: tool.ownerId,
    });
    return loanId;
  },
});

export const approve = mutation({
  args: { loanId: v.id("loans") },
  handler: async (ctx, { loanId }) => {
    const { user, loan, role } = await requireLoanParticipant(ctx, loanId);
    if (role !== "owner") throw appError("FORBIDDEN", "Only the tool's owner can approve.");
    await enforceRateLimit(ctx, "loanAction", user._id);
    assertTransition(loan.status, "approved", "owner");

    const tool = await loadTool(ctx, loan.toolId);
    if (tool.availabilityStatus !== "available") {
      throw appError("CONFLICT", "Mark the tool as available before approving requests.");
    }
    if (loan.endDate < todayIso(Date.now())) {
      throw appError("CONFLICT", "This request's dates have already passed.");
    }
    // Re-check inside the same transaction: concurrent approvals of
    // overlapping requests cannot both commit (Convex serializes conflicts).
    const approved = await approvedLoansFor(ctx, loan.toolId);
    if (approved.some((other) => rangesOverlap(other, loan))) {
      throw appError("CONFLICT", "Another loan is already approved for overlapping dates.");
    }

    const now = Date.now();
    await ctx.db.patch("loans", loanId, { status: "approved", approvedAt: now, updatedAt: now });
    await enqueueLoanNotification(ctx, {
      eventType: "borrow_request_approved",
      loan,
      toolName: tool.name,
      recipientId: loan.borrowerId,
    });

    // Automatically decline other pending requests that now conflict.
    const pending = await ctx.db
      .query("loans")
      .withIndex("by_tool_status", (q) => q.eq("toolId", loan.toolId).eq("status", "pending"))
      .take(500);
    let autoDeclined = 0;
    for (const other of pending) {
      if (other._id === loanId || !rangesOverlap(other, loan)) continue;
      await ctx.db.patch("loans", other._id, {
        status: "declined",
        declinedAt: now,
        updatedAt: now,
      });
      await enqueueLoanNotification(ctx, {
        eventType: "borrow_request_declined",
        loan: other,
        toolName: tool.name,
        recipientId: other.borrowerId,
      });
      autoDeclined++;
    }
    return { autoDeclined };
  },
});

export const decline = mutation({
  args: { loanId: v.id("loans") },
  handler: async (ctx, { loanId }) => {
    const { user, loan, role } = await requireLoanParticipant(ctx, loanId);
    if (role !== "owner") throw appError("FORBIDDEN", "Only the tool's owner can decline.");
    await enforceRateLimit(ctx, "loanAction", user._id);
    assertTransition(loan.status, "declined", "owner");
    const tool = await loadTool(ctx, loan.toolId);
    const now = Date.now();
    await ctx.db.patch("loans", loanId, { status: "declined", declinedAt: now, updatedAt: now });
    await enqueueLoanNotification(ctx, {
      eventType: "borrow_request_declined",
      loan,
      toolName: tool.name,
      recipientId: loan.borrowerId,
    });
    return null;
  },
});

export const cancel = mutation({
  args: { loanId: v.id("loans") },
  handler: async (ctx, { loanId }) => {
    const { user, loan, role } = await requireLoanParticipant(ctx, loanId);
    if (role !== "borrower") {
      throw appError("FORBIDDEN", "Only the borrower can cancel their request.");
    }
    await enforceRateLimit(ctx, "loanAction", user._id);
    assertTransition(loan.status, "cancelled", "borrower");
    const now = Date.now();
    await ctx.db.patch("loans", loanId, { status: "cancelled", cancelledAt: now, updatedAt: now });
    return null;
  },
});

/** Borrower signals they've handed the tool back. Does NOT complete the loan. */
export const markHandedBack = mutation({
  args: { loanId: v.id("loans") },
  handler: async (ctx, { loanId }) => {
    const { user, loan, role } = await requireLoanParticipant(ctx, loanId);
    if (role !== "borrower") throw appError("FORBIDDEN", "Only the borrower can do this.");
    await enforceRateLimit(ctx, "loanAction", user._id);
    if (loan.status !== "approved") {
      throw appError("CONFLICT", "Only active loans can be marked as handed back.");
    }
    if (loan.returnRequestedAt) return null; // idempotent
    const now = Date.now();
    await ctx.db.patch("loans", loanId, { returnRequestedAt: now, updatedAt: now });
    return null;
  },
});

/** Owner confirms they have the tool back. This completes the loan. */
export const confirmReturn = mutation({
  args: { loanId: v.id("loans") },
  handler: async (ctx, { loanId }) => {
    const { user, loan, role } = await requireLoanParticipant(ctx, loanId);
    if (role !== "owner") {
      throw appError("FORBIDDEN", "Only the tool's owner can confirm a return.");
    }
    await enforceRateLimit(ctx, "loanAction", user._id);
    assertTransition(loan.status, "returned", "owner");
    const tool = await loadTool(ctx, loan.toolId);
    const now = Date.now();
    await ctx.db.patch("loans", loanId, { status: "returned", returnedAt: now, updatedAt: now });
    await enqueueLoanNotification(ctx, {
      eventType: "loan_returned",
      loan,
      toolName: tool.name,
      recipientId: loan.borrowerId,
    });
    return null;
  },
});

// ---------------------------------------------------------------------------
// Queries
// ---------------------------------------------------------------------------

type LoanView = {
  _id: Id<"loans">;
  toolId: Id<"tools">;
  toolName: string;
  toolCategory: string;
  counterpartFirstName: string;
  startDate: string;
  endDate: string;
  status: LoanStatus;
  requestedAt: number;
  approvedAt?: number;
  returnRequestedAt?: number;
  returnedAt?: number;
  updatedAt: number;
};

async function toViews(
  ctx: QueryCtx,
  loans: Doc<"loans">[],
  counterpart: "ownerId" | "borrowerId",
): Promise<LoanView[]> {
  return await Promise.all(
    loans.map(async (loan) => {
      const [tool, other] = await Promise.all([
        ctx.db.get("tools", loan.toolId),
        ctx.db.get("users", loan[counterpart]),
      ]);
      return {
        _id: loan._id,
        toolId: loan.toolId,
        toolName: tool?.name ?? "Removed tool",
        toolCategory: tool?.category ?? "Other",
        counterpartFirstName: other ? firstName(other.name) : "Neighbor",
        startDate: loan.startDate,
        endDate: loan.endDate,
        status: loan.status,
        requestedAt: loan.requestedAt,
        approvedAt: loan.approvedAt,
        returnRequestedAt: loan.returnRequestedAt,
        returnedAt: loan.returnedAt,
        updatedAt: loan.updatedAt,
      };
    }),
  );
}

/** Requests I made as a borrower. */
export const myRequests = query({
  args: {},
  handler: async (ctx) => {
    const user = await getCurrentUser(ctx);
    if (!user) return [];
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_borrower", (q) => q.eq("borrowerId", user._id))
      .order("desc")
      .take(200);
    return await toViews(ctx, loans, "ownerId");
  },
});

/** Requests for tools I own. */
export const incoming = query({
  args: {},
  handler: async (ctx) => {
    const user = await getCurrentUser(ctx);
    if (!user) return [];
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_owner", (q) => q.eq("ownerId", user._id))
      .order("desc")
      .take(200);
    return await toViews(ctx, loans, "borrowerId");
  },
});

const ACTIVITY_LABELS: Record<Doc<"automationActivity">["eventType"], string> = {
  borrow_request_created: "Owner notified of new borrow request",
  borrow_request_approved: "Borrower notified of approval",
  borrow_request_declined: "Borrower notified that the request was declined",
  loan_returned: "Borrower notified that the return was confirmed",
  overdue_reminder: "Overdue reminder sent to borrower",
};

/**
 * Loan details for a participant (or admin): the timeline plus the
 * user-visible automation activity. Never exposes payloads or signatures.
 */
export const get = query({
  args: { loanId: v.id("loans") },
  handler: async (ctx, { loanId }) => {
    const { loan, role } = await requireLoanParticipant(ctx, loanId, { allowAdmin: true });
    const [tool, owner, borrower] = await Promise.all([
      ctx.db.get("tools", loan.toolId),
      ctx.db.get("users", loan.ownerId),
      ctx.db.get("users", loan.borrowerId),
    ]);
    const activity = await ctx.db
      .query("automationActivity")
      .withIndex("by_loan", (q) => q.eq("loanId", loanId))
      .order("desc")
      .take(50);

    return {
      _id: loan._id,
      viewerRole: role,
      tool: { _id: loan.toolId, name: tool?.name ?? "Removed tool", category: tool?.category },
      ownerFirstName: owner ? firstName(owner.name) : "Neighbor",
      ownerIsTrusted: owner?.isTrustedLender ?? false,
      borrowerFirstName: borrower ? firstName(borrower.name) : "Neighbor",
      startDate: loan.startDate,
      endDate: loan.endDate,
      status: loan.status,
      requestedAt: loan.requestedAt,
      approvedAt: loan.approvedAt,
      declinedAt: loan.declinedAt,
      cancelledAt: loan.cancelledAt,
      returnRequestedAt: loan.returnRequestedAt,
      returnedAt: loan.returnedAt,
      activity: activity.map((a) => ({
        _id: a._id,
        eventType: a.eventType,
        description: ACTIVITY_LABELS[a.eventType],
        status: a.status,
        createdAt: a.createdAt,
        sentAt: a.sentAt,
      })),
    };
  },
});

/** Dashboard overview counts. `today` is passed by the client (no Date.now in queries). */
export const dashboardSummary = query({
  args: { today: v.string() },
  handler: async (ctx, { today }) => {
    const user = await getCurrentUser(ctx);
    if (!user) return null;
    const [tools, asOwner, asBorrower] = await Promise.all([
      ctx.db
        .query("tools")
        .withIndex("by_owner", (q) => q.eq("ownerId", user._id))
        .take(500),
      ctx.db
        .query("loans")
        .withIndex("by_owner", (q) => q.eq("ownerId", user._id))
        .order("desc")
        .take(500),
      ctx.db
        .query("loans")
        .withIndex("by_borrower", (q) => q.eq("borrowerId", user._id))
        .order("desc")
        .take(500),
    ]);
    const isActive = (l: Doc<"loans">) => l.status === "approved";
    const recent = [...asOwner, ...asBorrower]
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, 6);

    return {
      activeListings: tools.filter((t) => t.availabilityStatus === "available").length,
      pendingIncoming: asOwner.filter((l) => l.status === "pending").length,
      activeLoans: asOwner.filter(isActive).length + asBorrower.filter(isActive).length,
      outstandingRequests: asBorrower.filter((l) => l.status === "pending").length,
      overdueBorrowed: asBorrower.filter((l) => isActive(l) && l.endDate < today).length,
      recentActivity: await Promise.all(
        recent.map(async (loan) => {
          const tool = await ctx.db.get("tools", loan.toolId);
          return {
            _id: loan._id,
            toolName: tool?.name ?? "Removed tool",
            status: loan.status,
            direction: loan.ownerId === user._id ? ("lending" as const) : ("borrowing" as const),
            startDate: loan.startDate,
            endDate: loan.endDate,
            updatedAt: loan.updatedAt,
          };
        }),
      ),
    };
  },
});
