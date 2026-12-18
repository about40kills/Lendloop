import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { canonicalJson, signBody } from "../../convex/lib/hmac";
import { addDaysIso, overdueReminderKey, todayIso } from "../../convex/lib/domain";
import { aliceAndBob, newBackend, type Backend } from "./helpers";
import type { Id } from "../../convex/_generated/dataModel";

const SECRET = "inbound-test-secret";
let counter = 0;

async function signedPost(
  t: Backend,
  path: string,
  payload: Record<string, unknown>,
  opts: { secret?: string; skewSeconds?: number; requestId?: string } = {},
) {
  const body = canonicalJson({ requestId: opts.requestId ?? `test-request-${++counter}`, ...payload });
  const { timestamp, signature } = await signBody(
    opts.secret ?? SECRET,
    body,
    Math.floor(Date.now() / 1000) + (opts.skewSeconds ?? 0),
  );
  return t.fetch(path, {
    method: "POST",
    headers: { "X-LendLoop-Timestamp": timestamp, "X-LendLoop-Signature": signature },
    body,
  });
}

/** An approved loan that ended `days` days ago. */
async function overdueLoan(t: Backend, days: number) {
  const { alice, bob, toolId } = await aliceAndBob(t);
  const endDate = addDaysIso(todayIso(), -days);
  const loanId = await t.run((ctx) =>
    ctx.db.insert("loans", {
      toolId,
      ownerId: alice.userId,
      borrowerId: bob.userId,
      startDate: addDaysIso(endDate, -2),
      endDate,
      status: "approved",
      requestedAt: 0,
      approvedAt: 0,
      updatedAt: 0,
    }),
  );
  return { loanId: loanId as Id<"loans">, alice, bob };
}

beforeEach(() => vi.stubEnv("N8N_INBOUND_SECRET", SECRET));
afterEach(() => vi.unstubAllEnvs());

describe("n8n endpoint authentication", () => {
  it("rejects unsigned requests", async () => {
    const t = newBackend();
    const res = await t.fetch("/n8n/overdue-loans", { method: "POST", body: '{"requestId":"abcdefgh1"}' });
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "unauthorized" });
  });

  it("rejects an invalid signature", async () => {
    const t = newBackend();
    expect((await signedPost(t, "/n8n/overdue-loans", {}, { secret: "wrong" })).status).toBe(401);
  });

  it("rejects an expired timestamp", async () => {
    const t = newBackend();
    expect((await signedPost(t, "/n8n/overdue-loans", {}, { skewSeconds: -600 })).status).toBe(401);
  });

  it("rejects a replayed request (same requestId)", async () => {
    const t = newBackend();
    expect((await signedPost(t, "/n8n/overdue-loans", {}, { requestId: "replay-me-123" })).status).toBe(200);
    expect((await signedPost(t, "/n8n/overdue-loans", {}, { requestId: "replay-me-123" })).status).toBe(409);
  });

  it("fails closed when the secret is not configured", async () => {
    vi.stubEnv("N8N_INBOUND_SECRET", "");
    const t = newBackend();
    expect((await signedPost(t, "/n8n/overdue-loans", {})).status).toBe(503);
  });
});

describe("GET overdue loans", () => {
  it("returns nothing when no loans are overdue", async () => {
    const t = newBackend();
    await aliceAndBob(t);
    const res = await signedPost(t, "/n8n/overdue-loans", {});
    expect(await res.json()).toMatchObject({ count: 0, loans: [] });
  });

  it("returns only the fields the reminder needs", async () => {
    const t = newBackend();
    const { loanId } = await overdueLoan(t, 3);
    const data = await (await signedPost(t, "/n8n/overdue-loans", {})).json();
    expect(data.count).toBe(1);
    expect(data.loans[0]).toEqual({
      loanId,
      period: 1,
      idempotencyKey: overdueReminderKey(loanId, 1),
      daysOverdue: 3,
      endDate: addDaysIso(todayIso(), -3),
      toolName: "Cordless Drill",
      borrower: { firstName: "Bob", email: "bob@example.com" },
    });
    expect(JSON.stringify(data)).not.toMatch(/alice|ownerId|clerk/i);
  });

  it("returns multiple overdue loans and skips returned ones", async () => {
    const t = newBackend();
    const first = await overdueLoan(t, 1);
    const second = await overdueLoan(t, 8);
    await t.run((ctx) => ctx.db.patch("loans", first.loanId, { status: "returned" }));
    const data = await (await signedPost(t, "/n8n/overdue-loans", {})).json();
    expect(data.loans.map((l: { loanId: string }) => l.loanId)).toEqual([second.loanId]);
    expect(data.loans[0].period).toBe(2);
  });
});

describe("reminder write-back", () => {
  it("records a sent reminder, then treats duplicates as no-ops", async () => {
    const t = newBackend();
    const { loanId } = await overdueLoan(t, 3);
    const result = { loanId, period: 1, idempotencyKey: overdueReminderKey(loanId, 1), status: "sent", provider: "mock" };
    const first = await signedPost(t, "/n8n/reminder-result", result);
    expect(await first.json()).toEqual({ recorded: true, duplicate: false });
    // A retry (new requestId, same idempotency key) must not create another record.
    const again = await signedPost(t, "/n8n/reminder-result", result);
    expect(await again.json()).toEqual({ recorded: false, duplicate: true });
    const rows = await t.run((ctx) => ctx.db.query("automationActivity").collect());
    expect(rows.filter((r) => r.eventType === "overdue_reminder")).toHaveLength(1);
    // And the loan is no longer returned as due for this period.
    const data = await (await signedPost(t, "/n8n/overdue-loans", {})).json();
    expect(data.count).toBe(0);
  });

  it("a failed reminder stays due, so the next run retries it", async () => {
    const t = newBackend();
    const { loanId } = await overdueLoan(t, 3);
    const key = overdueReminderKey(loanId, 1);
    await signedPost(t, "/n8n/reminder-result", {
      loanId, period: 1, idempotencyKey: key, status: "failed", provider: "resend", errorMessage: "Email provider error (503)",
    });
    const due = await (await signedPost(t, "/n8n/overdue-loans", {})).json();
    expect(due.count).toBe(1);
    // Successful retry upgrades the same record instead of adding one.
    await signedPost(t, "/n8n/reminder-result", { loanId, period: 1, idempotencyKey: key, status: "sent", provider: "resend" });
    const rows = await t.run((ctx) => ctx.db.query("automationActivity").collect());
    const reminders = rows.filter((r) => r.eventType === "overdue_reminder");
    expect(reminders).toHaveLength(1);
    expect(reminders[0]).toMatchObject({ status: "sent", provider: "resend" });
  });

  it("rejects idempotency keys Convex did not issue", async () => {
    const t = newBackend();
    const { loanId } = await overdueLoan(t, 3);
    const res = await signedPost(t, "/n8n/reminder-result", {
      loanId, period: 1, idempotencyKey: "invented-key", status: "sent", provider: "mock",
    });
    expect(res.status).toBe(422);
  });

  it("rejects malformed payloads", async () => {
    const t = newBackend();
    const res = await signedPost(t, "/n8n/reminder-result", { loanId: "x", status: "maybe" });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("invalid_payload");
  });

  it("rejects unknown loans", async () => {
    const t = newBackend();
    await aliceAndBob(t);
    const res = await signedPost(t, "/n8n/reminder-result", {
      loanId: "not-a-real-id", period: 0, idempotencyKey: "overdue-reminder:not-a-real-id:0", status: "sent", provider: "mock",
    });
    expect(res.status).toBe(422);
  });
});

describe("workflow error reporting", () => {
  it("records a sanitised error visible to admins", async () => {
    const t = newBackend();
    const res = await signedPost(t, "/n8n/workflow-error", {
      workflowName: "LendLoop · Overdue reminders",
      executionId: "42",
      errorSummary: `Request to https://secret.example/api failed with ${"a".repeat(64)}`,
      failedAt: new Date().toISOString(),
    });
    expect(res.status).toBe(200);
    const [row] = await t.run((ctx) => ctx.db.query("workflowErrors").collect());
    expect(row.errorSummary).toBe("Request to [url] failed with [redacted]");
    expect(row.resolved).toBe(false);
  });
});
