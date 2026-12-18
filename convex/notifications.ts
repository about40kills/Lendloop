/**
 * Outbox delivery: Convex → n8n.
 *
 *   deliver (internal action)
 *     1. claim     — atomically mark the event "sending" (a lease) so two
 *                    concurrent runs can never send the same event twice
 *     2. load      — resolve the recipient's first name + email at send time
 *                    (contact details are never stored in the outbox)
 *     3. POST      — canonical JSON, HMAC-signed, 30s timeout
 *     4. record    — delivered, or failed with exponential backoff
 *                    (30s, 1m, 2m, 4m, 8m), then "dead" for manual recovery
 *
 * A cron (crons.ts) re-drives anything whose scheduled retry was lost.
 */
import { v } from "convex/values";
import { env, internalAction, internalMutation, internalQuery } from "./_generated/server";
import { internal } from "./_generated/api";
import { canonicalJson, signBody, SIGNATURE_HEADER, TIMESTAMP_HEADER } from "./lib/hmac";
import { firstName, sanitizeError } from "./lib/format";

export const MAX_ATTEMPTS = 5;
const BASE_BACKOFF_MS = 30_000;
/** A "sending" claim older than this is assumed to have crashed. */
export const SENDING_LEASE_MS = 2 * 60_000;
/** Generous: a free-tier n8n host (0.1 CPU) can take ~20s to answer. */
const REQUEST_TIMEOUT_MS = 30_000;

export function backoffMs(attempt: number): number {
  return BASE_BACKOFF_MS * 2 ** Math.max(0, attempt - 1);
}

// ---------------------------------------------------------------------------
// Internal state transitions
// ---------------------------------------------------------------------------

export const claim = internalMutation({
  args: { eventId: v.string() },
  handler: async (ctx, { eventId }) => {
    const event = await ctx.db
      .query("notificationOutbox")
      .withIndex("by_eventId", (q) => q.eq("eventId", eventId))
      .unique();
    if (!event) return { claimed: false as const, reason: "missing" };
    const now = Date.now();
    const leaseExpired =
      event.deliveryStatus === "sending" && (event.lastAttemptAt ?? 0) + SENDING_LEASE_MS < now;
    const due =
      (event.deliveryStatus === "pending" || event.deliveryStatus === "failed") &&
      (event.nextAttemptAt ?? 0) <= now;
    if (!due && !leaseExpired) return { claimed: false as const, reason: event.deliveryStatus };
    const attempt = event.attemptCount + 1;
    await ctx.db.patch("notificationOutbox", event._id, {
      deliveryStatus: "sending",
      attemptCount: attempt,
      lastAttemptAt: now,
    });
    return { claimed: true as const, attempt };
  },
});

export const loadForDelivery = internalQuery({
  args: { eventId: v.string() },
  handler: async (ctx, { eventId }) => {
    const event = await ctx.db
      .query("notificationOutbox")
      .withIndex("by_eventId", (q) => q.eq("eventId", eventId))
      .unique();
    if (!event) return null;
    const recipient = await ctx.db.get("users", event.recipientId);
    return {
      eventId: event.eventId,
      eventType: event.eventType,
      loanId: event.loanId,
      createdAt: event.createdAt,
      payload: event.payload,
      recipient: recipient
        ? { firstName: firstName(recipient.name), email: recipient.email }
        : null,
    };
  },
});

export const recordResult = internalMutation({
  args: {
    eventId: v.string(),
    outcome: v.union(v.literal("delivered"), v.literal("failed")),
    provider: v.string(),
    error: v.optional(v.string()),
    /** Errors that retrying cannot fix (e.g. recipient has no email). */
    permanent: v.optional(v.boolean()),
  },
  handler: async (ctx, { eventId, outcome, provider, error, permanent }) => {
    const event = await ctx.db
      .query("notificationOutbox")
      .withIndex("by_eventId", (q) => q.eq("eventId", eventId))
      .unique();
    if (!event || event.deliveryStatus === "delivered") return;
    const activity = await ctx.db
      .query("automationActivity")
      .withIndex("by_idempotencyKey", (q) => q.eq("idempotencyKey", eventId))
      .unique();
    const now = Date.now();

    if (outcome === "delivered") {
      await ctx.db.patch("notificationOutbox", event._id, {
        deliveryStatus: "delivered",
        nextAttemptAt: undefined,
        lastError: undefined,
      });
      if (activity) {
        await ctx.db.patch("automationActivity", activity._id, {
          status: "sent",
          provider,
          sentAt: now,
          errorMessage: undefined,
        });
      }
      return;
    }

    const message = sanitizeError(error ?? "Unknown delivery error");
    const giveUp = permanent || event.attemptCount >= MAX_ATTEMPTS;
    const nextAttemptAt = giveUp ? undefined : now + backoffMs(event.attemptCount);
    await ctx.db.patch("notificationOutbox", event._id, {
      deliveryStatus: giveUp ? "dead" : "failed",
      nextAttemptAt,
      lastError: message,
    });
    if (activity) {
      await ctx.db.patch("automationActivity", activity._id, {
        status: "failed",
        provider,
        errorMessage: message,
      });
    }
    if (nextAttemptAt !== undefined) {
      await ctx.scheduler.runAt(nextAttemptAt, internal.notifications.deliver, { eventId });
    }
  },
});

/** Finds events whose retry is due (or whose lease expired) and re-drives them. */
export const redriveDue = internalMutation({
  args: {},
  handler: async (ctx): Promise<{ redriven: number }> => {
    const now = Date.now();
    const due = [
      ...(await ctx.db
        .query("notificationOutbox")
        .withIndex("by_status_nextAttempt", (q) => q.eq("deliveryStatus", "pending").lte("nextAttemptAt", now))
        .take(50)),
      ...(await ctx.db
        .query("notificationOutbox")
        .withIndex("by_status_nextAttempt", (q) => q.eq("deliveryStatus", "failed").lte("nextAttemptAt", now))
        .take(50)),
      ...(await ctx.db
        .query("notificationOutbox")
        .withIndex("by_status_nextAttempt", (q) => q.eq("deliveryStatus", "sending"))
        .take(50)
        .then((rows) => rows.filter((r) => (r.lastAttemptAt ?? 0) + SENDING_LEASE_MS < now))),
    ];
    for (const event of due) {
      await ctx.scheduler.runAfter(0, internal.notifications.deliver, { eventId: event.eventId });
    }
    return { redriven: due.length };
  },
});

// ---------------------------------------------------------------------------
// The action that talks to n8n
// ---------------------------------------------------------------------------

type LoadedEvent = {
  eventId: string;
  eventType: string;
  loanId: string;
  createdAt: number;
  payload: { toolName: string; startDate: string; endDate: string };
  recipient: { firstName: string; email: string } | null;
};

type N8nResponse = { status?: unknown; provider?: unknown; errorMessage?: unknown };

export const deliver = internalAction({
  args: { eventId: v.string() },
  handler: async (ctx, { eventId }): Promise<{ delivered?: boolean; skipped?: string }> => {
    const claimResult: { claimed: true; attempt: number } | { claimed: false; reason: string } =
      await ctx.runMutation(internal.notifications.claim, { eventId });
    if (!claimResult.claimed) return { skipped: claimResult.reason };

    const fail = (error: string, permanent = false) =>
      ctx.runMutation(internal.notifications.recordResult, {
        eventId,
        outcome: "failed",
        provider: "n8n",
        error,
        permanent,
      });

    const url = env.N8N_WEBHOOK_URL;
    const secret = env.N8N_WEBHOOK_SECRET;
    if (!url || !secret) {
      await fail("Automation service is not configured (N8N_WEBHOOK_URL / N8N_WEBHOOK_SECRET).");
      return { delivered: false };
    }

    const event: LoadedEvent | null = await ctx.runQuery(internal.notifications.loadForDelivery, {
      eventId,
    });
    if (!event) return { skipped: "missing" };
    if (!event.recipient?.email) {
      await fail("Recipient has no email address on file.", true);
      return { delivered: false };
    }

    // Minimal payload: only what the email needs. No IDs of other users.
    const appUrl = (env.APP_BASE_URL ?? "http://localhost:3000").replace(/\/$/, "");
    const body = canonicalJson({
      eventId: event.eventId,
      eventType: event.eventType,
      occurredAt: new Date(event.createdAt).toISOString(),
      attempt: claimResult.attempt,
      loan: {
        id: event.loanId,
        toolName: event.payload.toolName,
        startDate: event.payload.startDate,
        endDate: event.payload.endDate,
        url: `${appUrl}/dashboard/loans/${event.loanId}`,
      },
      recipient: event.recipient,
    });
    const { timestamp, signature } = await signBody(secret, body);

    let response: Response;
    try {
      response = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          [TIMESTAMP_HEADER]: timestamp,
          [SIGNATURE_HEADER]: signature,
          "Idempotency-Key": event.eventId,
        },
        body,
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (e) {
      await fail(`Network error contacting automation service: ${(e as Error).name}`);
      return { delivered: false };
    }

    let result: N8nResponse = {};
    try {
      result = (await response.json()) as N8nResponse;
    } catch {
      // Non-JSON response; treated as failure below.
    }
    const provider = typeof result.provider === "string" ? result.provider.slice(0, 40) : "n8n";

    if (response.ok && result.status === "sent") {
      await ctx.runMutation(internal.notifications.recordResult, {
        eventId,
        outcome: "delivered",
        provider,
      });
      return { delivered: true };
    }
    const reason =
      typeof result.errorMessage === "string" ? result.errorMessage : `HTTP ${response.status}`;
    await ctx.runMutation(internal.notifications.recordResult, {
      eventId,
      outcome: "failed",
      provider,
      error: reason,
    });
    return { delivered: false };
  },
});
