import { v } from "convex/values";
import { internalMutation, mutation, query } from "./_generated/server";
import { getCurrentUser } from "./lib/auth";
import { appError } from "./lib/errors";
import { LIMITS } from "./lib/domain";
import { sanitizeText } from "./lib/validation";

function displayName(identity: {
  name?: string;
  givenName?: string;
  familyName?: string;
  nickname?: string;
  email?: string;
}): string {
  const fromParts = [identity.givenName, identity.familyName].filter(Boolean).join(" ");
  const raw =
    identity.name || fromParts || identity.nickname || identity.email?.split("@")[0] || "Neighbor";
  return sanitizeText(raw).slice(0, LIMITS.userNameMax) || "Neighbor";
}

/**
 * Create or refresh the Convex user record for the signed-in Clerk user.
 *
 * Takes NO arguments: everything comes from the verified JWT, so a client
 * cannot create a record for someone else or choose its own role. New users
 * always start as role "user" and not trusted.
 */
export const store = mutation({
  args: {},
  returns: v.id("users"),
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw appError("UNAUTHENTICATED", "Please sign in to continue.");

    const name = displayName(identity);
    const email = (identity.email ?? "").toLowerCase().slice(0, 254);
    const now = Date.now();

    const existing = await ctx.db
      .query("users")
      .withIndex("by_clerkId", (q) => q.eq("clerkId", identity.subject))
      .unique();

    if (existing) {
      if (existing.name !== name || existing.email !== email) {
        await ctx.db.patch("users", existing._id, { name, email, updatedAt: now });
      }
      return existing._id;
    }

    return await ctx.db.insert("users", {
      clerkId: identity.subject,
      name,
      email,
      role: "user",
      isTrustedLender: false,
      createdAt: now,
      updatedAt: now,
    });
  },
});

/** The signed-in user's own profile (or null). Never returns clerkId. */
export const me = query({
  args: {},
  handler: async (ctx) => {
    const user = await getCurrentUser(ctx);
    if (!user) return null;
    return {
      _id: user._id,
      name: user.name,
      email: user.email,
      role: user.role,
      isTrustedLender: user.isTrustedLender,
      createdAt: user.createdAt,
    };
  },
});

/**
 * Bootstrap the first administrator. INTERNAL: not callable from any client.
 * Run from a trusted terminal with deployment credentials:
 *   npx convex run users:bootstrapAdmin '{"email":"you@example.com"}'
 * The user must have signed in at least once so their record exists.
 */
export const bootstrapAdmin = internalMutation({
  args: { email: v.string() },
  handler: async (ctx, { email }) => {
    const normalized = email.trim().toLowerCase();
    const user = await ctx.db
      .query("users")
      .withIndex("by_email", (q) => q.eq("email", normalized))
      .first();
    if (!user) throw new Error(`No user with email ${normalized}. Sign in once first.`);
    await ctx.db.patch("users", user._id, { role: "admin", updatedAt: Date.now() });
    return { userId: user._id, role: "admin" as const };
  },
});
