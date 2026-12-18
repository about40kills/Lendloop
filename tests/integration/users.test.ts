import { describe, expect, it } from "vitest";
import { api, internal } from "../../convex/_generated/api";
import { newBackend, signIn } from "./helpers";

describe("users.store (Clerk → Convex identity sync)", () => {
  it("rejects anonymous callers", async () => {
    const t = newBackend();
    await expect(t.mutation(api.users.store, {})).rejects.toThrow(/sign in/i);
  });

  it("creates a regular, untrusted user from the verified identity", async () => {
    const t = newBackend();
    const { as, userId } = await signIn(t, "alice", { name: "Alice Doe" });
    const me = await as.query(api.users.me, {});
    expect(me).toMatchObject({
      _id: userId,
      name: "Alice Doe",
      email: "alice@example.com",
      role: "user",
      isTrustedLender: false,
    });
    expect(me).not.toHaveProperty("clerkId");
  });

  it("is idempotent and refreshes profile fields without duplicating", async () => {
    const t = newBackend();
    const first = await signIn(t, "bob", { name: "Bob" });
    const again = t.withIdentity({ ...first.identity, name: "Robert" });
    const secondId = await again.mutation(api.users.store, {});
    expect(secondId).toEqual(first.userId);
    const all = await t.run((ctx) => ctx.db.query("users").collect());
    expect(all).toHaveLength(1);
    expect(all[0].name).toBe("Robert");
  });

  it("never lets a client choose its role (store accepts no arguments)", async () => {
    const t = newBackend();
    const { as } = await signIn(t, "mallory");
    await expect(
      // @ts-expect-error — deliberately sending a forbidden argument
      as.mutation(api.users.store, { role: "admin", isTrustedLender: true }),
    ).rejects.toThrow();
    const me = await as.query(api.users.me, {});
    expect(me?.role).toBe("user");
    expect(me?.isTrustedLender).toBe(false);
  });

  it("does not downgrade or upgrade an existing role on re-sync", async () => {
    const t = newBackend();
    const admin = await signIn(t, "root", { role: "admin" });
    await admin.as.mutation(api.users.store, {});
    expect((await admin.as.query(api.users.me, {}))?.role).toBe("admin");
  });

  it("me returns null for anonymous callers", async () => {
    const t = newBackend();
    expect(await t.query(api.users.me, {})).toBeNull();
  });
});

describe("users.bootstrapAdmin (internal, operator-only)", () => {
  it("promotes an existing user by email", async () => {
    const t = newBackend();
    const { as } = await signIn(t, "ops");
    await t.mutation(internal.users.bootstrapAdmin, { email: "OPS@example.com" });
    expect((await as.query(api.users.me, {}))?.role).toBe("admin");
  });

  it("is registered as an internal function (not client-callable)", async () => {
    // convex-test does not simulate the public/internal boundary, so assert
    // the registration flag the real Convex backend enforces.
    const mod = await import("../../convex/users");
    expect((mod.bootstrapAdmin as unknown as { isInternal: boolean }).isInternal).toBe(true);
    expect((mod.store as unknown as { isPublic: boolean }).isPublic).toBe(true);
  });
});
