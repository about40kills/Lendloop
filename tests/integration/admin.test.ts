import { describe, expect, it } from "vitest";
import { api } from "../../convex/_generated/api";
import { aliceAndBob, day, newBackend, signIn } from "./helpers";

const page = { paginationOpts: { numItems: 20, cursor: null } };

describe("admin: access control", () => {
  it("regular users cannot call any admin query", async () => {
    const t = newBackend();
    const { bob } = await aliceAndBob(t);
    await expect(bob.as.query(api.admin.stats, { today: day(0) })).rejects.toThrow(/administrator/i);
    await expect(bob.as.query(api.admin.listTools, page)).rejects.toThrow(/administrator/i);
    await expect(bob.as.query(api.admin.listLoans, page)).rejects.toThrow(/administrator/i);
    await expect(bob.as.query(api.admin.listUsers, page)).rejects.toThrow(/administrator/i);
    await expect(bob.as.query(api.admin.recentAuditLog, {})).rejects.toThrow(/administrator/i);
    await expect(bob.as.query(api.admin.automationHealth, {})).rejects.toThrow(/administrator/i);
  });

  it("anonymous callers cannot call admin queries", async () => {
    const t = newBackend();
    await expect(t.query(api.admin.stats, { today: day(0) })).rejects.toThrow(/sign in/i);
  });

  it("a user cannot mark themselves as trusted", async () => {
    const t = newBackend();
    const { bob } = await aliceAndBob(t);
    await expect(
      bob.as.mutation(api.admin.setTrustedLender, { userId: bob.userId, trusted: true }),
    ).rejects.toThrow(/administrator/i);
    expect((await bob.as.query(api.users.me, {}))?.isTrustedLender).toBe(false);
  });

  it("a user cannot remove another user's listing through the admin API", async () => {
    const t = newBackend();
    const { bob, toolId } = await aliceAndBob(t);
    await expect(
      bob.as.mutation(api.admin.removeListing, { toolId, reason: "spam" }),
    ).rejects.toThrow(/administrator/i);
  });
});

describe("admin: operations", () => {
  it("admin can remove any listing; the action is audited", async () => {
    const t = newBackend();
    const { bob, toolId } = await aliceAndBob(t);
    const admin = await signIn(t, "root", { role: "admin" });
    const loanId = await bob.as.mutation(api.loans.request, { toolId, startDate: day(1), endDate: day(2) });
    await admin.as.mutation(api.admin.removeListing, { toolId, reason: "Prohibited item" });
    expect((await t.run((ctx) => ctx.db.get("tools", toolId)))?.availabilityStatus).toBe("removed");
    expect((await t.run((ctx) => ctx.db.get("loans", loanId)))?.status).toBe("declined");
    const log = await admin.as.query(api.admin.recentAuditLog, {});
    expect(log[0]).toMatchObject({ action: "remove_listing", targetId: toolId, actorName: "User ROOT" });
  });

  it("admin removal requires a reason", async () => {
    const t = newBackend();
    const { toolId } = await aliceAndBob(t);
    const admin = await signIn(t, "root", { role: "admin" });
    await expect(admin.as.mutation(api.admin.removeListing, { toolId, reason: " " })).rejects.toThrow(
      /reason/i,
    );
  });

  it("admin can mark a lender as trusted; it shows on listings", async () => {
    const t = newBackend();
    const { alice, bob } = await aliceAndBob(t);
    const admin = await signIn(t, "root", { role: "admin" });
    await admin.as.mutation(api.admin.setTrustedLender, { userId: alice.userId, trusted: true });
    const [tool] = await bob.as.query(api.tools.browse, {});
    expect(tool.lender.isTrustedLender).toBe(true);
    const log = await admin.as.query(api.admin.recentAuditLog, {});
    expect(log[0].action).toBe("set_trusted_lender");
  });

  it("admin sees stats and all loans including overdue", async () => {
    const t = newBackend();
    const { alice, bob, toolId } = await aliceAndBob(t);
    const admin = await signIn(t, "root", { role: "admin" });
    const loanId = await bob.as.mutation(api.loans.request, { toolId, startDate: day(0), endDate: day(1) });
    await alice.as.mutation(api.loans.approve, { loanId });
    const stats = await admin.as.query(api.admin.stats, { today: day(3) });
    expect(stats).toMatchObject({
      totalUsers: 3,
      totalListings: 1,
      activeLoans: 1,
      pendingRequests: 0,
      overdueLoans: 1,
    });
    const loans = await admin.as.query(api.admin.listLoans, page);
    expect(loans.page[0]).toMatchObject({ toolName: "Cordless Drill", status: "approved" });
  });

  it("admin can view any loan's details", async () => {
    const t = newBackend();
    const { bob, toolId } = await aliceAndBob(t);
    const admin = await signIn(t, "root", { role: "admin" });
    const loanId = await bob.as.mutation(api.loans.request, { toolId, startDate: day(1), endDate: day(2) });
    expect((await admin.as.query(api.loans.get, { loanId })).viewerRole).toBe("admin");
  });

  it("admin cannot approve loans on behalf of an owner", async () => {
    const t = newBackend();
    const { bob, toolId } = await aliceAndBob(t);
    const admin = await signIn(t, "root", { role: "admin" });
    const loanId = await bob.as.mutation(api.loans.request, { toolId, startDate: day(1), endDate: day(2) });
    await expect(admin.as.mutation(api.loans.approve, { loanId })).rejects.toThrow(/not found/i);
  });
});
