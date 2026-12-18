import { convexTest } from "convex-test";
import rateLimiter from "@convex-dev/rate-limiter/test";
import schema from "../../convex/schema";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { modules } from "./setup";

export function newBackend() {
  const t = convexTest(schema, modules);
  rateLimiter.register(t);
  return t;
}

export type Backend = ReturnType<typeof newBackend>;

/** Signs a user in (as Clerk would) and syncs their Convex record. */
export async function signIn(
  t: Backend,
  key: string,
  opts: { role?: "user" | "admin"; name?: string } = {},
) {
  const identity = {
    subject: `user_${key}`,
    issuer: "https://test.clerk.accounts.dev",
    tokenIdentifier: `https://test.clerk.accounts.dev|user_${key}`,
    name: opts.name ?? `User ${key.toUpperCase()}`,
    email: `${key}@example.com`,
  };
  const as = t.withIdentity(identity);
  const userId: Id<"users"> = await as.mutation(api.users.store, {});
  if (opts.role === "admin") {
    await t.run(async (ctx) => ctx.db.patch("users", userId, { role: "admin" }));
  }
  return { as, userId, identity };
}

export const TOOL = {
  name: "Cordless Drill",
  category: "Power Tools" as const,
  condition: "Good" as const,
  description: "18V drill with two batteries.",
};

/** YYYY-MM-DD n days from the real current date (mutations use Date.now). */
export function day(offset: number): string {
  return new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
}

/** Alice owns a drill, Bob is a borrower. */
export async function aliceAndBob(t: Backend) {
  const alice = await signIn(t, "alice", { name: "Alice Owner" });
  const bob = await signIn(t, "bob", { name: "Bob Borrower" });
  const toolId = await alice.as.mutation(api.tools.create, TOOL);
  return { alice, bob, toolId };
}
