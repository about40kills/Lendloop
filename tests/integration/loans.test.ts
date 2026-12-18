import { describe, expect, it } from "vitest";
import { api } from "../../convex/_generated/api";
import { aliceAndBob, day, newBackend, signIn } from "./helpers";

describe("loans: request validation", () => {
  it("creates a pending request and queues an owner notification", async () => {
    const t = newBackend();
    const { alice, bob, toolId } = await aliceAndBob(t);
    const loanId = await bob.as.mutation(api.loans.request, { toolId, startDate: day(1), endDate: day(3) });
    const loan = await t.run((ctx) => ctx.db.get("loans", loanId));
    expect(loan).toMatchObject({ status: "pending", ownerId: alice.userId, borrowerId: bob.userId });

    const outbox = await t.run((ctx) => ctx.db.query("notificationOutbox").collect());
    expect(outbox).toHaveLength(1);
    expect(outbox[0]).toMatchObject({
      eventType: "borrow_request_created",
      recipientId: alice.userId,
      deliveryStatus: "pending",
      eventId: `notify:borrow_request_created:${loanId}`,
    });
    // Outbox payload holds no personal data.
    expect(Object.keys(outbox[0].payload).sort()).toEqual(["endDate", "startDate", "toolName"]);
  });

  it("rejects borrowing your own tool", async () => {
    const t = newBackend();
    const { alice, toolId } = await aliceAndBob(t);
    await expect(
      alice.as.mutation(api.loans.request, { toolId, startDate: day(1), endDate: day(2) }),
    ).rejects.toThrow(/own tool/i);
  });

  it("rejects invalid date ranges", async () => {
    const t = newBackend();
    const { bob, toolId } = await aliceAndBob(t);
    const cases: [string, string, RegExp][] = [
      [day(3), day(1), /on or after/i],
      [day(-2), day(1), /past/i],
      ["2026-02-30", day(1), /valid date/i],
      [day(1), day(40), /at most/i],
    ];
    for (const [startDate, endDate, message] of cases) {
      await expect(bob.as.mutation(api.loans.request, { toolId, startDate, endDate })).rejects.toThrow(
        message,
      );
    }
  });

  it("rejects a duplicate overlapping request from the same borrower", async () => {
    const t = newBackend();
    const { bob, toolId } = await aliceAndBob(t);
    await bob.as.mutation(api.loans.request, { toolId, startDate: day(1), endDate: day(3) });
    await expect(
      bob.as.mutation(api.loans.request, { toolId, startDate: day(2), endDate: day(4) }),
    ).rejects.toThrow(/already have a pending/i);
  });

  it("rejects requests that overlap an approved loan", async () => {
    const t = newBackend();
    const { alice, bob, toolId } = await aliceAndBob(t);
    const carol = await signIn(t, "carol");
    const loanId = await bob.as.mutation(api.loans.request, { toolId, startDate: day(1), endDate: day(3) });
    await alice.as.mutation(api.loans.approve, { loanId });
    await expect(
      carol.as.mutation(api.loans.request, { toolId, startDate: day(3), endDate: day(5) }),
    ).rejects.toThrow(/already booked/i);
    // Adjacent dates are fine.
    await carol.as.mutation(api.loans.request, { toolId, startDate: day(4), endDate: day(5) });
  });

  it("rejects requests for unavailable tools", async () => {
    const t = newBackend();
    const { alice, bob, toolId } = await aliceAndBob(t);
    await alice.as.mutation(api.tools.update, {
      toolId,
      name: "Cordless Drill",
      category: "Power Tools",
      condition: "Good",
      description: "",
      availabilityStatus: "unavailable",
    });
    await expect(
      bob.as.mutation(api.loans.request, { toolId, startDate: day(1), endDate: day(2) }),
    ).rejects.toThrow(/not currently available/i);
  });
});

describe("loans: approval, decline, cancellation", () => {
  it("owner approves; conflicting pending requests are auto-declined", async () => {
    const t = newBackend();
    const { alice, bob, toolId } = await aliceAndBob(t);
    const carol = await signIn(t, "carol");
    const bobLoan = await bob.as.mutation(api.loans.request, { toolId, startDate: day(1), endDate: day(3) });
    const carolLoan = await carol.as.mutation(api.loans.request, { toolId, startDate: day(2), endDate: day(4) });
    const result = await alice.as.mutation(api.loans.approve, { loanId: bobLoan });
    expect(result.autoDeclined).toBe(1);
    expect((await t.run((ctx) => ctx.db.get("loans", bobLoan)))?.status).toBe("approved");
    expect((await t.run((ctx) => ctx.db.get("loans", carolLoan)))?.status).toBe("declined");
  });

  it("user A cannot approve a request for user B's tool", async () => {
    const t = newBackend();
    const { bob, toolId } = await aliceAndBob(t);
    const mallory = await signIn(t, "mallory");
    const loanId = await bob.as.mutation(api.loans.request, { toolId, startDate: day(1), endDate: day(2) });
    // A stranger gets NOT_FOUND (no probing); the borrower gets FORBIDDEN.
    await expect(mallory.as.mutation(api.loans.approve, { loanId })).rejects.toThrow(/not found/i);
    await expect(bob.as.mutation(api.loans.approve, { loanId })).rejects.toThrow(/only the tool's owner/i);
    expect((await t.run((ctx) => ctx.db.get("loans", loanId)))?.status).toBe("pending");
  });

  it("approval is rejected when the tool was made unavailable", async () => {
    const t = newBackend();
    const { alice, bob, toolId } = await aliceAndBob(t);
    const loanId = await bob.as.mutation(api.loans.request, { toolId, startDate: day(1), endDate: day(2) });
    await t.run((ctx) => ctx.db.patch("tools", toolId, { availabilityStatus: "unavailable" }));
    await expect(alice.as.mutation(api.loans.approve, { loanId })).rejects.toThrow(/available before/i);
  });

  it("cannot approve twice or approve a declined request", async () => {
    const t = newBackend();
    const { alice, bob, toolId } = await aliceAndBob(t);
    const a = await bob.as.mutation(api.loans.request, { toolId, startDate: day(1), endDate: day(2) });
    await alice.as.mutation(api.loans.approve, { loanId: a });
    await expect(alice.as.mutation(api.loans.approve, { loanId: a })).rejects.toThrow(/no longer/i);
    const b = await bob.as.mutation(api.loans.request, { toolId, startDate: day(5), endDate: day(6) });
    await alice.as.mutation(api.loans.decline, { loanId: b });
    await expect(alice.as.mutation(api.loans.approve, { loanId: b })).rejects.toThrow(/no longer/i);
  });

  it("only the borrower can cancel, and only while pending", async () => {
    const t = newBackend();
    const { alice, bob, toolId } = await aliceAndBob(t);
    const loanId = await bob.as.mutation(api.loans.request, { toolId, startDate: day(1), endDate: day(2) });
    await expect(alice.as.mutation(api.loans.cancel, { loanId })).rejects.toThrow(/only the borrower/i);
    await bob.as.mutation(api.loans.cancel, { loanId });
    expect((await t.run((ctx) => ctx.db.get("loans", loanId)))?.status).toBe("cancelled");
    await expect(bob.as.mutation(api.loans.cancel, { loanId })).rejects.toThrow(/no longer/i);
  });
});

describe("loans: return workflow", () => {
  it("borrower can flag hand-back but only the owner completes the return", async () => {
    const t = newBackend();
    const { alice, bob, toolId } = await aliceAndBob(t);
    const loanId = await bob.as.mutation(api.loans.request, { toolId, startDate: day(0), endDate: day(1) });
    await alice.as.mutation(api.loans.approve, { loanId });

    await expect(bob.as.mutation(api.loans.confirmReturn, { loanId })).rejects.toThrow(/only the tool's owner/i);
    await bob.as.mutation(api.loans.markHandedBack, { loanId });
    let loan = await t.run((ctx) => ctx.db.get("loans", loanId));
    expect(loan?.status).toBe("approved");
    expect(loan?.returnRequestedAt).toBeTypeOf("number");

    await alice.as.mutation(api.loans.confirmReturn, { loanId });
    loan = await t.run((ctx) => ctx.db.get("loans", loanId));
    expect(loan?.status).toBe("returned");
    expect(loan?.returnedAt).toBeTypeOf("number");
    // Completed loans cannot be modified.
    await expect(alice.as.mutation(api.loans.confirmReturn, { loanId })).rejects.toThrow(/no longer/i);
    await expect(bob.as.mutation(api.loans.cancel, { loanId })).rejects.toThrow(/no longer/i);

    const events = await t.run((ctx) => ctx.db.query("notificationOutbox").collect());
    expect(events.map((e) => e.eventType).sort()).toEqual([
      "borrow_request_approved",
      "borrow_request_created",
      "loan_returned",
    ]);
  });

  it("cannot return a loan that was never approved", async () => {
    const t = newBackend();
    const { alice, bob, toolId } = await aliceAndBob(t);
    const loanId = await bob.as.mutation(api.loans.request, { toolId, startDate: day(1), endDate: day(2) });
    await expect(alice.as.mutation(api.loans.confirmReturn, { loanId })).rejects.toThrow(/no longer/i);
  });
});

describe("loans: private data access", () => {
  it("a non-participant cannot read a loan", async () => {
    const t = newBackend();
    const { bob, toolId } = await aliceAndBob(t);
    const eve = await signIn(t, "eve");
    const loanId = await bob.as.mutation(api.loans.request, { toolId, startDate: day(1), endDate: day(2) });
    await expect(eve.as.query(api.loans.get, { loanId })).rejects.toThrow(/not found/i);
    await expect(t.query(api.loans.get, { loanId })).rejects.toThrow(/sign in/i);
  });

  it("participants see first names only and the automation activity", async () => {
    const t = newBackend();
    const { alice, bob, toolId } = await aliceAndBob(t);
    const loanId = await bob.as.mutation(api.loans.request, { toolId, startDate: day(1), endDate: day(2) });
    const view = await alice.as.query(api.loans.get, { loanId });
    expect(view.viewerRole).toBe("owner");
    expect(view.borrowerFirstName).toBe("Bob");
    expect(view.activity).toHaveLength(1);
    expect(JSON.stringify(view)).not.toMatch(/@example\.com|signature|payload/i);
  });

  it("myRequests / incoming only return the caller's loans", async () => {
    const t = newBackend();
    const { alice, bob, toolId } = await aliceAndBob(t);
    const eve = await signIn(t, "eve");
    await bob.as.mutation(api.loans.request, { toolId, startDate: day(1), endDate: day(2) });
    expect(await bob.as.query(api.loans.myRequests, {})).toHaveLength(1);
    expect(await alice.as.query(api.loans.incoming, {})).toHaveLength(1);
    expect(await eve.as.query(api.loans.myRequests, {})).toHaveLength(0);
    expect(await eve.as.query(api.loans.incoming, {})).toHaveLength(0);
  });

  it("dashboard summary counts reflect the caller only", async () => {
    const t = newBackend();
    const { alice, bob, toolId } = await aliceAndBob(t);
    const loanId = await bob.as.mutation(api.loans.request, { toolId, startDate: day(0), endDate: day(1) });
    const aliceSummary = await alice.as.query(api.loans.dashboardSummary, { today: day(0) });
    expect(aliceSummary).toMatchObject({ activeListings: 1, pendingIncoming: 1, activeLoans: 0 });
    await alice.as.mutation(api.loans.approve, { loanId });
    const bobSummary = await bob.as.query(api.loans.dashboardSummary, { today: day(5) });
    expect(bobSummary).toMatchObject({ activeLoans: 1, outstandingRequests: 0, overdueBorrowed: 1 });
  });
});

describe("rate limiting", () => {
  it("throttles rapid tool creation", async () => {
    const t = newBackend();
    const { as } = await signIn(t, "spammer");
    const results = [];
    for (let i = 0; i < 8; i++) {
      results.push(
        await as
          .mutation(api.tools.create, {
            name: `Tool ${i}`,
            category: "Other",
            condition: "Good",
            description: "",
          })
          .then(() => "ok", (e: Error) => e.message),
      );
    }
    expect(results.filter((r) => r === "ok").length).toBe(5);
    expect(results.at(-1)).toMatch(/too many requests/i);
  });
});
