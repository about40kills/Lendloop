import { convexTest } from "convex-test";
import schema from "../../convex/schema";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { modules } from "./setup";

export function newBackend() {
  return convexTest(schema, modules);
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
