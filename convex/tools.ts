import { v } from "convex/values";
import { mutation, query, type QueryCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { categoryValidator, conditionValidator } from "./schema";
import { getCurrentUser, requireAuthenticatedUser, requireToolOwner } from "./lib/auth";
import { appError } from "./lib/errors";
import { enforceRateLimit } from "./lib/rateLimits";
import { firstIssueMessage, toolInputSchema } from "./lib/validation";
import { removeTool } from "./lib/toolRemoval";
import { firstName } from "./lib/format";

const PUBLIC_LIMIT = 24;
const BROWSE_LIMIT = 200;

// ---------------------------------------------------------------------------
// Public (anonymous) access
// ---------------------------------------------------------------------------

/**
 * The ONLY tool query available to anonymous visitors.
 * Returns tool name and category — nothing else (no IDs, owners, dates).
 */
export const listPublic = query({
  args: { category: v.optional(categoryValidator) },
  returns: v.array(v.object({ name: v.string(), category: categoryValidator })),
  handler: async (ctx, { category }) => {
    const tools = category
      ? await ctx.db
          .query("tools")
          .withIndex("by_status_category", (q) =>
            q.eq("availabilityStatus", "available").eq("category", category),
          )
          .order("desc")
          .take(PUBLIC_LIMIT)
      : await ctx.db
          .query("tools")
          .withIndex("by_status", (q) => q.eq("availabilityStatus", "available"))
          .order("desc")
          .take(PUBLIC_LIMIT);
    return tools.map((tool) => ({ name: tool.name, category: tool.category }));
  },
});

// ---------------------------------------------------------------------------
// Authenticated browsing
// ---------------------------------------------------------------------------

type OwnerSummary = { firstName: string; isTrustedLender: boolean };

async function ownerSummaries(
  ctx: QueryCtx,
  ownerIds: Id<"users">[],
): Promise<Map<Id<"users">, OwnerSummary>> {
  const unique = [...new Set(ownerIds)];
  const owners = await Promise.all(unique.map((id) => ctx.db.get("users", id)));
  const map = new Map<Id<"users">, OwnerSummary>();
  owners.forEach((owner, i) => {
    if (owner) {
      map.set(unique[i], { firstName: firstName(owner.name), isTrustedLender: owner.isTrustedLender });
    }
  });
  return map;
}

/** Available tools for signed-in members. Owners are shown by first name only. */
export const browse = query({
  args: { category: v.optional(categoryValidator) },
  handler: async (ctx, { category }) => {
    const user = await requireAuthenticatedUser(ctx);
    const tools = category
      ? await ctx.db
          .query("tools")
          .withIndex("by_status_category", (q) =>
            q.eq("availabilityStatus", "available").eq("category", category),
          )
          .order("desc")
          .take(BROWSE_LIMIT)
      : await ctx.db
          .query("tools")
          .withIndex("by_status", (q) => q.eq("availabilityStatus", "available"))
          .order("desc")
          .take(BROWSE_LIMIT);
    const owners = await ownerSummaries(ctx, tools.map((t) => t.ownerId));
    return tools.map((tool) => ({
      _id: tool._id,
      name: tool.name,
      category: tool.category,
      condition: tool.condition,
      description: tool.description,
      availabilityStatus: tool.availabilityStatus,
      isOwn: tool.ownerId === user._id,
      lender: owners.get(tool.ownerId) ?? { firstName: "Neighbor", isTrustedLender: false },
    }));
  },
});

/**
 * One tool's details plus the date ranges it is already booked (approved
 * loans only — no borrower identities) so a borrower can pick free dates.
 */
export const get = query({
  args: { toolId: v.id("tools") },
  handler: async (ctx, { toolId }) => {
    const user = await requireAuthenticatedUser(ctx);
    const tool = await ctx.db.get("tools", toolId);
    if (!tool || tool.availabilityStatus === "removed") return null;
    const isOwn = tool.ownerId === user._id;
    // Other members may only view listings that are currently offered.
    if (!isOwn && tool.availabilityStatus !== "available") return null;

    const approved = await ctx.db
      .query("loans")
      .withIndex("by_tool_status", (q) => q.eq("toolId", toolId).eq("status", "approved"))
      .take(100);
    const myPending = await ctx.db
      .query("loans")
      .withIndex("by_tool_status", (q) => q.eq("toolId", toolId).eq("status", "pending"))
      .take(200);

    const owners = await ownerSummaries(ctx, [tool.ownerId]);
    return {
      _id: tool._id,
      name: tool.name,
      category: tool.category,
      condition: tool.condition,
      description: tool.description,
      availabilityStatus: tool.availabilityStatus,
      createdAt: tool.createdAt,
      isOwn,
      lender: owners.get(tool.ownerId) ?? { firstName: "Neighbor", isTrustedLender: false },
      bookedRanges: approved.map((l) => ({ startDate: l.startDate, endDate: l.endDate })),
      myPendingRequests: myPending
        .filter((l) => l.borrowerId === user._id)
        .map((l) => ({ _id: l._id, startDate: l.startDate, endDate: l.endDate })),
    };
  },
});

/** The signed-in user's own listings with pending-request counts. */
export const myListings = query({
  args: {},
  handler: async (ctx) => {
    const user = await getCurrentUser(ctx);
    if (!user) return [];
    const tools = await ctx.db
      .query("tools")
      .withIndex("by_owner", (q) => q.eq("ownerId", user._id))
      .order("desc")
      .take(200);
    const visible = tools.filter((t) => t.availabilityStatus !== "removed");
    return await Promise.all(
      visible.map(async (tool) => {
        const pending = await ctx.db
          .query("loans")
          .withIndex("by_tool_status", (q) => q.eq("toolId", tool._id).eq("status", "pending"))
          .take(50);
        const active = await ctx.db
          .query("loans")
          .withIndex("by_tool_status", (q) => q.eq("toolId", tool._id).eq("status", "approved"))
          .take(50);
        return {
          _id: tool._id,
          name: tool.name,
          category: tool.category,
          condition: tool.condition,
          description: tool.description,
          availabilityStatus: tool.availabilityStatus,
          createdAt: tool.createdAt,
          updatedAt: tool.updatedAt,
          pendingRequestCount: pending.length,
          activeLoanCount: active.length,
        };
      }),
    );
  },
});

// ---------------------------------------------------------------------------
// Mutations
// ---------------------------------------------------------------------------

const toolArgs = {
  name: v.string(),
  category: categoryValidator,
  condition: conditionValidator,
  description: v.string(),
};

function parseToolInput(input: unknown) {
  const parsed = toolInputSchema.safeParse(input);
  if (!parsed.success) throw appError("INVALID_INPUT", firstIssueMessage(parsed.error));
  return parsed.data;
}

export const create = mutation({
  args: toolArgs,
  returns: v.id("tools"),
  handler: async (ctx, args) => {
    const user = await requireAuthenticatedUser(ctx);
    await enforceRateLimit(ctx, "createTool", user._id);
    const input = parseToolInput(args);
    const now = Date.now();
    return await ctx.db.insert("tools", {
      ...input,
      // ownerId comes from the verified identity, never from the client.
      ownerId: user._id,
      availabilityStatus: "available",
      createdAt: now,
      updatedAt: now,
    });
  },
});

export const update = mutation({
  args: {
    toolId: v.id("tools"),
    ...toolArgs,
    availabilityStatus: v.union(v.literal("available"), v.literal("unavailable")),
  },
  handler: async (ctx, { toolId, availabilityStatus, ...rest }) => {
    const { tool } = await requireToolOwner(ctx, toolId);
    const input = parseToolInput(rest);
    await ctx.db.patch("tools", tool._id, {
      ...input,
      availabilityStatus,
      updatedAt: Date.now(),
    });
    return null;
  },
});

export const remove = mutation({
  args: { toolId: v.id("tools") },
  handler: async (ctx, { toolId }) => {
    const { tool } = await requireToolOwner(ctx, toolId);
    return await removeTool(ctx, tool, { allowActiveLoan: false, reason: "Removed by owner" });
  },
});
