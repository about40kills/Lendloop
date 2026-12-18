/**
 * Server-to-server endpoints for n8n. Served at
 * https://<deployment>.convex.site/n8n/... (local: http://127.0.0.1:3211).
 *
 * Every request must:
 *   1. carry a valid HMAC-SHA256 signature over `${timestamp}.${rawBody}`
 *      made with N8N_INBOUND_SECRET (a different key from the outbound one),
 *   2. have a timestamp within ±5 minutes,
 *   3. include a never-before-seen `requestId` (replay protection),
 *   4. pass schema validation.
 * Failures get a generic response; the reason is only logged server-side.
 */
import { httpRouter } from "convex/server";
import type { z } from "zod";
import { env, httpAction, type ActionCtx } from "./_generated/server";
import { internal } from "./_generated/api";
import { SIGNATURE_HEADER, TIMESTAMP_HEADER, verifySignature } from "./lib/hmac";
import { reminderResultSchema, workflowErrorSchema } from "./lib/validation";
import { todayIso } from "./lib/domain";
import { rateLimiter } from "./lib/rateLimits";

const MAX_BODY_BYTES = 32 * 1024;
const http = httpRouter();

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

type AuthResult = { ok: true; data: Record<string, unknown> } | { ok: false; response: Response };

async function authenticate(ctx: ActionCtx, request: Request): Promise<AuthResult> {
  const secret = env.N8N_INBOUND_SECRET;
  if (!secret) {
    console.error("n8n endpoint called but N8N_INBOUND_SECRET is not configured");
    return { ok: false, response: json(503, { error: "not_configured" }) };
  }

  const limit = await rateLimiter.limit(ctx, "n8nInbound");
  if (!limit.ok) return { ok: false, response: json(429, { error: "rate_limited" }) };

  const body = await request.text();
  if (body.length > MAX_BODY_BYTES) return { ok: false, response: json(413, { error: "too_large" }) };

  const verdict = await verifySignature({
    secret,
    body,
    timestamp: request.headers.get(TIMESTAMP_HEADER),
    signature: request.headers.get(SIGNATURE_HEADER),
  });
  if (!verdict.ok) {
    console.warn(`Rejected n8n request: ${verdict.reason}`);
    return { ok: false, response: json(401, { error: "unauthorized" }) };
  }

  let data: unknown;
  try {
    data = JSON.parse(body);
  } catch {
    return { ok: false, response: json(400, { error: "invalid_json" }) };
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    return { ok: false, response: json(400, { error: "invalid_body" }) };
  }
  const requestId = (data as { requestId?: unknown }).requestId;
  if (typeof requestId !== "string" || !/^[A-Za-z0-9:_-]{8,100}$/.test(requestId)) {
    return { ok: false, response: json(400, { error: "missing_request_id" }) };
  }
  const fresh = await ctx.runMutation(internal.automation.registerRequest, { requestId });
  if (!fresh) {
    console.warn("Rejected replayed n8n request");
    return { ok: false, response: json(409, { error: "replayed_request" }) };
  }
  return { ok: true, data: data as Record<string, unknown> };
}

function parse<T extends z.ZodTypeAny>(schema: T, data: unknown):
  | { ok: true; value: z.infer<T> }
  | { ok: false; response: Response } {
  const parsed = schema.safeParse(data);
  if (!parsed.success) {
    return {
      ok: false,
      response: json(400, {
        error: "invalid_payload",
        fields: parsed.error.issues.map((i) => i.path.join(".")).slice(0, 10),
      }),
    };
  }
  return { ok: true, value: parsed.data };
}

/** n8n asks which overdue loans need a reminder right now. */
http.route({
  path: "/n8n/overdue-loans",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const auth = await authenticate(ctx, request);
    if (!auth.ok) return auth.response;
    const now = Date.now();
    const loans = await ctx.runQuery(internal.automation.overdueLoansDue, {
      today: todayIso(now),
      now,
    });
    return json(200, { generatedAt: new Date(now).toISOString(), count: loans.length, loans });
  }),
});

/** n8n reports the outcome of one reminder. Idempotent on idempotencyKey. */
http.route({
  path: "/n8n/reminder-result",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const auth = await authenticate(ctx, request);
    if (!auth.ok) return auth.response;
    const parsed = parse(reminderResultSchema, auth.data);
    if (!parsed.ok) return parsed.response;
    const result = await ctx.runMutation(internal.automation.recordReminderResult, parsed.value);
    if (!result.ok) return json(422, { error: result.error });
    return json(200, { recorded: !result.duplicate, duplicate: result.duplicate });
  }),
});

/** The n8n error workflow reports a failed execution. */
http.route({
  path: "/n8n/workflow-error",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const auth = await authenticate(ctx, request);
    if (!auth.ok) return auth.response;
    const parsed = parse(workflowErrorSchema, auth.data);
    if (!parsed.ok) return parsed.response;
    await ctx.runMutation(internal.automation.recordWorkflowError, parsed.value);
    return json(200, { recorded: true });
  }),
});

export default http;
