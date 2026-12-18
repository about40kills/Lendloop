import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../../convex/_generated/api";
import { verifySignature } from "../../convex/lib/hmac";
import { MAX_ATTEMPTS } from "../../convex/notifications";
import { aliceAndBob, day, newBackend, type Backend } from "./helpers";

const SECRET = "outbound-test-secret";

async function createRequest(t: Backend) {
  const { alice, bob, toolId } = await aliceAndBob(t);
  const loanId = await bob.as.mutation(api.loans.request, { toolId, startDate: day(1), endDate: day(2) });
  return { alice, bob, loanId, eventId: `notify:borrow_request_created:${loanId}` };
}

const outbox = (t: Backend, eventId: string) =>
  t.run((ctx) =>
    ctx.db
      .query("notificationOutbox")
      .withIndex("by_eventId", (q) => q.eq("eventId", eventId))
      .unique(),
  );
const activity = (t: Backend, key: string) =>
  t.run((ctx) =>
    ctx.db
      .query("automationActivity")
      .withIndex("by_idempotencyKey", (q) => q.eq("idempotencyKey", key))
      .unique(),
  );

function mockN8n(response: { status: number; body: unknown } | Error) {
  const fetchMock = vi.fn(async () => {
    if (response instanceof Error) throw response;
    return new Response(JSON.stringify(response.body), { status: response.status });
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

beforeEach(() => {
  vi.stubEnv("N8N_WEBHOOK_URL", "https://n8n.test/webhook/lendloop-notify");
  vi.stubEnv("N8N_WEBHOOK_SECRET", SECRET);
  vi.stubEnv("APP_BASE_URL", "https://app.test");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("notification delivery", () => {
  it("sends a signed, minimal payload and marks the event delivered", async () => {
    const t = newBackend();
    const { eventId, loanId } = await createRequest(t);
    const fetchMock = mockN8n({ status: 200, body: { status: "sent", provider: "mock" } });

    await t.action(internal.notifications.deliver, { eventId });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://n8n.test/webhook/lendloop-notify");
    const headers = init.headers as Record<string, string>;
    const body = init.body as string;
    // The receiver can verify the signature with the shared secret.
    expect(
      await verifySignature({
        secret: SECRET,
        body,
        timestamp: headers["X-LendLoop-Timestamp"],
        signature: headers["X-LendLoop-Signature"],
      }),
    ).toEqual({ ok: true });
    const payload = JSON.parse(body);
    expect(payload).toMatchObject({
      eventId,
      eventType: "borrow_request_created",
      loan: { id: loanId, toolName: "Cordless Drill", url: `https://app.test/dashboard/loans/${loanId}` },
      recipient: { firstName: "Alice", email: "alice@example.com" },
    });
    // Data minimisation: no borrower identity, no internal user IDs.
    expect(body).not.toMatch(/bob@example\.com|Bob|ownerId|borrowerId|clerk/i);

    expect(await outbox(t, eventId)).toMatchObject({ deliveryStatus: "delivered", attemptCount: 1 });
    expect(await activity(t, eventId)).toMatchObject({ status: "sent", provider: "mock" });
  });

  it("records failure with exponential backoff when n8n is unreachable", async () => {
    const t = newBackend();
    const { eventId } = await createRequest(t);
    mockN8n(new TypeError("fetch failed"));
    const before = Date.now();
    await t.action(internal.notifications.deliver, { eventId });
    const event = await outbox(t, eventId);
    expect(event?.deliveryStatus).toBe("failed");
    expect(event?.lastError).toMatch(/network error/i);
    expect(event!.nextAttemptAt! - before).toBeGreaterThanOrEqual(30_000);
    expect(await activity(t, eventId)).toMatchObject({ status: "failed" });
  });

  it("treats an n8n 'failed' delivery result as a failure, not a success", async () => {
    const t = newBackend();
    const { eventId } = await createRequest(t);
    mockN8n({ status: 200, body: { status: "failed", provider: "resend", errorMessage: "Email provider error (500)" } });
    await t.action(internal.notifications.deliver, { eventId });
    expect(await outbox(t, eventId)).toMatchObject({ deliveryStatus: "failed", lastError: "Email provider error (500)" });
  });

  it("stops after MAX_ATTEMPTS and marks the event dead for manual recovery", async () => {
    const t = newBackend();
    const { eventId } = await createRequest(t);
    mockN8n({ status: 500, body: {} });
    for (let i = 0; i < MAX_ATTEMPTS; i++) {
      // Make the retry due now instead of waiting for backoff.
      await t.run(async (ctx) => {
        const e = await ctx.db.query("notificationOutbox").withIndex("by_eventId", (q) => q.eq("eventId", eventId)).unique();
        await ctx.db.patch("notificationOutbox", e!._id, { nextAttemptAt: 0 });
      });
      await t.action(internal.notifications.deliver, { eventId });
    }
    const event = await outbox(t, eventId);
    expect(event).toMatchObject({ deliveryStatus: "dead", attemptCount: MAX_ATTEMPTS });
    expect(event?.nextAttemptAt).toBeUndefined();
  });

  it("an admin can re-queue a dead notification; the retry is audited", async () => {
    const t = newBackend();
    const { eventId } = await createRequest(t);
    await t.run(async (ctx) => {
      const e = await ctx.db.query("notificationOutbox").withIndex("by_eventId", (q) => q.eq("eventId", eventId)).unique();
      await ctx.db.patch("notificationOutbox", e!._id, { deliveryStatus: "dead", attemptCount: MAX_ATTEMPTS });
    });
    const { signIn } = await import("./helpers");
    const admin = await signIn(t, "root", { role: "admin" });
    const health = await admin.as.query(api.admin.automationHealth, {});
    expect(health.undelivered).toHaveLength(1);
    await admin.as.mutation(api.admin.retryNotification, { outboxId: health.undelivered[0]._id });
    expect(await outbox(t, eventId)).toMatchObject({ deliveryStatus: "pending", attemptCount: 0 });
    expect((await admin.as.query(api.admin.recentAuditLog, {}))[0].action).toBe("retry_notification");
  });

  it("never sends the same event twice, even if delivery is triggered again", async () => {
    const t = newBackend();
    const { eventId } = await createRequest(t);
    const fetchMock = mockN8n({ status: 200, body: { status: "sent", provider: "mock" } });
    await t.action(internal.notifications.deliver, { eventId });
    await t.action(internal.notifications.deliver, { eventId });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("an in-flight claim blocks a concurrent second delivery", async () => {
    const t = newBackend();
    const { eventId } = await createRequest(t);
    const first = await t.mutation(internal.notifications.claim, { eventId });
    const second = await t.mutation(internal.notifications.claim, { eventId });
    expect(first.claimed).toBe(true);
    expect(second).toEqual({ claimed: false, reason: "sending" });
  });

  it("keeps events queued (not lost) when n8n is not configured", async () => {
    vi.stubEnv("N8N_WEBHOOK_URL", "");
    const t = newBackend();
    const { eventId } = await createRequest(t);
    const fetchMock = mockN8n({ status: 200, body: {} });
    await t.action(internal.notifications.deliver, { eventId });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(await outbox(t, eventId)).toMatchObject({ deliveryStatus: "failed" });
  });

  it("gives up immediately when the recipient has no email", async () => {
    const t = newBackend();
    const { eventId, alice } = await createRequest(t);
    await t.run((ctx) => ctx.db.patch("users", alice.userId, { email: "" }));
    mockN8n({ status: 200, body: { status: "sent" } });
    await t.action(internal.notifications.deliver, { eventId });
    expect(await outbox(t, eventId)).toMatchObject({ deliveryStatus: "dead" });
  });

  it("the re-drive job picks up due retries and expired leases", async () => {
    const t = newBackend();
    const { eventId } = await createRequest(t);
    await t.run(async (ctx) => {
      const e = await ctx.db.query("notificationOutbox").withIndex("by_eventId", (q) => q.eq("eventId", eventId)).unique();
      await ctx.db.patch("notificationOutbox", e!._id, { deliveryStatus: "sending", lastAttemptAt: 0 });
    });
    expect(await t.mutation(internal.notifications.redriveDue, {})).toEqual({ redriven: 1 });
  });
});
