import { describe, expect, it } from "vitest";
import { api } from "../../convex/_generated/api";
import { aliceAndBob, day, newBackend, signIn, TOOL } from "./helpers";

describe("tools: public listing privacy", () => {
  it("returns only name and category to anonymous visitors", async () => {
    const t = newBackend();
    await aliceAndBob(t);
    const list = await t.query(api.tools.listPublic, {});
    expect(list).toEqual([{ name: "Cordless Drill", category: "Power Tools" }]);
    for (const item of list) {
      expect(Object.keys(item).sort()).toEqual(["category", "name"]);
    }
  });

  it("filters by category and hides unavailable/removed tools", async () => {
    const t = newBackend();
    const { alice, toolId } = await aliceAndBob(t);
    await alice.as.mutation(api.tools.create, { ...TOOL, name: "Rake", category: "Garden" });
    expect(await t.query(api.tools.listPublic, { category: "Garden" })).toEqual([
      { name: "Rake", category: "Garden" },
    ]);
    await alice.as.mutation(api.tools.update, { toolId, ...TOOL, availabilityStatus: "unavailable" });
    const names = (await t.query(api.tools.listPublic, {})).map((x) => x.name);
    expect(names).toEqual(["Rake"]);
  });
});

describe("tools: create / update / remove", () => {
  it("anonymous visitor cannot create a tool", async () => {
    const t = newBackend();
    await expect(t.mutation(api.tools.create, TOOL)).rejects.toThrow(/sign in/i);
  });

  it("sets the owner from the verified identity", async () => {
    const t = newBackend();
    const { alice, toolId } = await aliceAndBob(t);
    const tool = await t.run((ctx) => ctx.db.get("tools", toolId));
    expect(tool?.ownerId).toEqual(alice.userId);
  });

  it("rejects invalid input on the backend", async () => {
    const t = newBackend();
    const { as } = await signIn(t, "alice");
    await expect(as.mutation(api.tools.create, { ...TOOL, name: "  " })).rejects.toThrow(
      /at least/i,
    );
    await expect(
      as.mutation(api.tools.create, { ...TOOL, description: "x".repeat(1001) }),
    ).rejects.toThrow(/at most/i);
  });

  it("owner can edit their listing", async () => {
    const t = newBackend();
    const { alice, toolId } = await aliceAndBob(t);
    await alice.as.mutation(api.tools.update, {
      toolId,
      ...TOOL,
      name: "Impact Drill",
      availabilityStatus: "available",
    });
    expect((await t.run((ctx) => ctx.db.get("tools", toolId)))?.name).toBe("Impact Drill");
  });

  it("user A cannot edit user B's tool", async () => {
    const t = newBackend();
    const { bob, toolId } = await aliceAndBob(t);
    await expect(
      bob.as.mutation(api.tools.update, { toolId, ...TOOL, name: "Mine now", availabilityStatus: "available" }),
    ).rejects.toThrow(/your own listings/i);
    expect((await t.run((ctx) => ctx.db.get("tools", toolId)))?.name).toBe("Cordless Drill");
  });

  it("user A cannot delete user B's tool", async () => {
    const t = newBackend();
    const { bob, toolId } = await aliceAndBob(t);
    await expect(bob.as.mutation(api.tools.remove, { toolId })).rejects.toThrow(/your own listings/i);
    expect((await t.run((ctx) => ctx.db.get("tools", toolId)))?.availabilityStatus).toBe("available");
  });

  it("owner removal soft-deletes and auto-declines pending requests", async () => {
    const t = newBackend();
    const { alice, bob, toolId } = await aliceAndBob(t);
    const loanId = await bob.as.mutation(api.loans.request, { toolId, startDate: day(1), endDate: day(2) });
    const result = await alice.as.mutation(api.tools.remove, { toolId });
    expect(result.declinedRequests).toBe(1);
    expect((await t.run((ctx) => ctx.db.get("tools", toolId)))?.availabilityStatus).toBe("removed");
    expect((await t.run((ctx) => ctx.db.get("loans", loanId)))?.status).toBe("declined");
  });

  it("owner cannot remove a tool that is currently lent out", async () => {
    const t = newBackend();
    const { alice, bob, toolId } = await aliceAndBob(t);
    const loanId = await bob.as.mutation(api.loans.request, { toolId, startDate: day(0), endDate: day(2) });
    await alice.as.mutation(api.loans.approve, { loanId });
    await expect(alice.as.mutation(api.tools.remove, { toolId })).rejects.toThrow(/lent out/i);
  });

  it("browse never exposes owner email or ids, only first name and trust", async () => {
    const t = newBackend();
    const { bob } = await aliceAndBob(t);
    const [tool] = await bob.as.query(api.tools.browse, {});
    expect(tool.lender).toEqual({ firstName: "Alice", isTrustedLender: false });
    expect(JSON.stringify(tool)).not.toMatch(/alice@example\.com|ownerId|clerk/i);
    expect(tool.isOwn).toBe(false);
  });

  it("browse requires sign-in", async () => {
    const t = newBackend();
    await expect(t.query(api.tools.browse, {})).rejects.toThrow(/sign in/i);
  });
});
