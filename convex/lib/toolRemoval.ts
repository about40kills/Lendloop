import type { Doc } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { appError } from "./errors";
import { enqueueLoanNotification } from "./outbox";

/**
 * Remove a listing (soft delete, preserving loan history). Pending requests
 * are declined automatically and their borrowers notified.
 *
 * Owners cannot remove a tool that is currently lent out — they must confirm
 * its return first. Administrators may remove it (moderation); the active
 * loan stays intact so the return can still be confirmed.
 */
export async function removeTool(
  ctx: MutationCtx,
  tool: Doc<"tools">,
  options: { allowActiveLoan: boolean; reason?: string },
): Promise<{ declinedRequests: number }> {
  const active = await ctx.db
    .query("loans")
    .withIndex("by_tool_status", (q) => q.eq("toolId", tool._id).eq("status", "approved"))
    .first();
  if (active && !options.allowActiveLoan) {
    throw appError(
      "CONFLICT",
      "This tool is currently lent out. Confirm its return before removing the listing.",
    );
  }

  const now = Date.now();
  const pending = await ctx.db
    .query("loans")
    .withIndex("by_tool_status", (q) => q.eq("toolId", tool._id).eq("status", "pending"))
    .take(500);
  for (const loan of pending) {
    await ctx.db.patch("loans", loan._id, { status: "declined", declinedAt: now, updatedAt: now });
    await enqueueLoanNotification(ctx, {
      eventType: "borrow_request_declined",
      loan,
      toolName: tool.name,
      recipientId: loan.borrowerId,
    });
  }

  await ctx.db.patch("tools", tool._id, {
    availabilityStatus: "removed",
    removedReason: options.reason,
    updatedAt: now,
  });
  return { declinedRequests: pending.length };
}

