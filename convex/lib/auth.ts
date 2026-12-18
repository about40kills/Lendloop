/**
 * Centralized authorization helpers.
 *
 * Every public query/mutation that touches private data MUST go through one
 * of these. Identity always comes from the Clerk JWT verified by Convex
 * (`ctx.auth.getUserIdentity()`), never from client-supplied IDs.
 */
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { appError } from "./errors";

type Ctx = QueryCtx | MutationCtx;

/** Returns the signed-in user's record, or null if anonymous / not yet synced. */
export async function getCurrentUser(ctx: Ctx): Promise<Doc<"users"> | null> {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) return null;
  return await ctx.db
    .query("users")
    .withIndex("by_clerkId", (q) => q.eq("clerkId", identity.subject))
    .unique();
}

export async function requireAuthenticatedUser(ctx: Ctx): Promise<Doc<"users">> {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) throw appError("UNAUTHENTICATED", "Please sign in to continue.");
  const user = await ctx.db
    .query("users")
    .withIndex("by_clerkId", (q) => q.eq("clerkId", identity.subject))
    .unique();
  if (!user) {
    // The client calls users.store right after sign-in; this is a short race.
    throw appError("UNAUTHENTICATED", "Your account is still being set up. Please retry.");
  }
  return user;
}

export function isAdmin(user: Doc<"users">): boolean {
  return user.role === "admin";
}

export async function requireAdmin(ctx: Ctx): Promise<Doc<"users">> {
  const user = await requireAuthenticatedUser(ctx);
  if (!isAdmin(user)) throw appError("FORBIDDEN", "Administrator access is required.");
  return user;
}

/**
 * Loads a tool the current user owns. Admins are NOT implicitly owners:
 * admin-only operations use requireAdmin explicitly.
 */
export async function requireToolOwner(
  ctx: Ctx,
  toolId: Id<"tools">,
): Promise<{ user: Doc<"users">; tool: Doc<"tools"> }> {
  const user = await requireAuthenticatedUser(ctx);
  const tool = await ctx.db.get("tools", toolId);
  if (!tool || tool.availabilityStatus === "removed") {
    throw appError("NOT_FOUND", "Tool not found.");
  }
  if (tool.ownerId !== user._id) {
    throw appError("FORBIDDEN", "You can only manage your own listings.");
  }
  return { user, tool };
}

export type LoanRole = "owner" | "borrower" | "admin";

/**
 * Loads a loan the current user participates in (or any loan, for admins).
 * Non-participants get NOT_FOUND so loan IDs cannot be probed.
 */
export async function requireLoanParticipant(
  ctx: Ctx,
  loanId: Id<"loans">,
  options: { allowAdmin?: boolean } = {},
): Promise<{ user: Doc<"users">; loan: Doc<"loans">; role: LoanRole }> {
  const user = await requireAuthenticatedUser(ctx);
  const loan = await ctx.db.get("loans", loanId);
  if (!loan) throw appError("NOT_FOUND", "Loan not found.");
  if (loan.ownerId === user._id) return { user, loan, role: "owner" };
  if (loan.borrowerId === user._id) return { user, loan, role: "borrower" };
  if (options.allowAdmin && isAdmin(user)) return { user, loan, role: "admin" };
  throw appError("NOT_FOUND", "Loan not found.");
}
