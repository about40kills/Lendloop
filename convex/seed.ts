/**
 * Development seed data. INTERNAL — run from a trusted terminal only:
 *   npx convex run seed:sampleData
 * Every record is flagged `isSample: true` so it is never confused with real
 * users, and `seed:clearSampleData` removes it again.
 */
import { v } from "convex/values";
import { internalMutation } from "./_generated/server";
import { addDaysIso, todayIso } from "./lib/domain";
import type { Id } from "./_generated/dataModel";
import type { ToolCategory, ToolCondition } from "./lib/domain";

const SAMPLE_USERS = [
  { key: "maya", name: "Maya Okafor (sample)", trusted: true },
  { key: "jonas", name: "Jonas Becker (sample)", trusted: false },
  { key: "priya", name: "Priya Raman (sample)", trusted: true },
];

const SAMPLE_TOOLS: {
  owner: string;
  name: string;
  category: ToolCategory;
  condition: ToolCondition;
  description: string;
}[] = [
  { owner: "maya", name: "Cordless Drill (18V)", category: "Power Tools", condition: "Good", description: "Two batteries, charger and a basic bit set." },
  { owner: "maya", name: "Pressure Washer", category: "Cleaning", condition: "Like New", description: "Great for patios and bikes. Hose included." },
  { owner: "jonas", name: "Hedge Trimmer", category: "Garden", condition: "Good", description: "Electric, 50cm blade. Extension cable available on request." },
  { owner: "jonas", name: "4-Person Tent", category: "Camping", condition: "Fair", description: "Waterproof, easy pitch. One small patched hole." },
  { owner: "priya", name: "Stand Mixer", category: "Kitchen", condition: "Like New", description: "With dough hook, whisk and paddle." },
  { owner: "priya", name: "Car Jack & Stands", category: "Automotive", condition: "Good", description: "2-tonne trolley jack plus two axle stands." },
  { owner: "priya", name: "Folding Ladder", category: "Other", condition: "Good", description: "3.5m multi-position ladder." },
];

export const sampleData = internalMutation({
  args: {},
  handler: async (ctx) => {
    const existing = await ctx.db
      .query("users")
      .withIndex("by_clerkId", (q) => q.eq("clerkId", "sample_maya"))
      .unique();
    if (existing) return { created: 0, note: "Sample data already present." };

    const now = Date.now();
    const ids = new Map<string, Id<"users">>();
    for (const u of SAMPLE_USERS) {
      ids.set(
        u.key,
        await ctx.db.insert("users", {
          clerkId: `sample_${u.key}`,
          name: u.name,
          email: `${u.key}@sample.lendloop.invalid`,
          role: "user",
          isTrustedLender: u.trusted,
          isSample: true,
          createdAt: now,
          updatedAt: now,
        }),
      );
    }
    for (const t of SAMPLE_TOOLS) {
      await ctx.db.insert("tools", {
        name: t.name,
        category: t.category,
        condition: t.condition,
        description: t.description,
        ownerId: ids.get(t.owner)!,
        availabilityStatus: "available",
        isSample: true,
        createdAt: now,
        updatedAt: now,
      });
    }
    return { created: SAMPLE_USERS.length + SAMPLE_TOOLS.length };
  },
});

export const clearSampleData = internalMutation({
  args: {},
  handler: async (ctx) => {
    let removed = 0;
    for (const u of SAMPLE_USERS) {
      const user = await ctx.db
        .query("users")
        .withIndex("by_clerkId", (q) => q.eq("clerkId", `sample_${u.key}`))
        .unique();
      if (!user) continue;
      const tools = await ctx.db.query("tools").withIndex("by_owner", (q) => q.eq("ownerId", user._id)).collect();
      for (const tool of tools) {
        const loans = await ctx.db
          .query("loans")
          .withIndex("by_owner", (q) => q.eq("ownerId", user._id))
          .collect();
        if (loans.some((l) => l.toolId === tool._id)) {
          await ctx.db.patch("tools", tool._id, { availabilityStatus: "removed" });
        } else {
          await ctx.db.delete("tools", tool._id);
        }
        removed++;
      }
    }
    return { removed };
  },
});

/**
 * Dev/demo helper: shift an APPROVED loan's dates into the past so it is
 * `daysOverdue` days overdue. Internal only (CLI / dashboard).
 *   npx convex run seed:makeLoanOverdue '{"loanId":"...","daysOverdue":3}'
 */
export const makeLoanOverdue = internalMutation({
  args: { loanId: v.id("loans"), daysOverdue: v.number() },
  handler: async (ctx, { loanId, daysOverdue }) => {
    const loan = await ctx.db.get("loans", loanId);
    if (!loan || loan.status !== "approved") throw new Error("Loan must exist and be approved.");
    const endDate = addDaysIso(todayIso(), -Math.max(1, Math.floor(daysOverdue)));
    const startDate = addDaysIso(endDate, -2);
    await ctx.db.patch("loans", loanId, { startDate, endDate, updatedAt: Date.now() });
    return { startDate, endDate };
  },
});
