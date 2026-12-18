import { HOUR, MINUTE, RateLimiter } from "@convex-dev/rate-limiter";
import { components } from "../_generated/api";
import type { MutationCtx } from "../_generated/server";
import type { Id } from "../_generated/dataModel";
import { appError } from "./errors";

/**
 * Per-user limits on write operations that create data or trigger
 * notifications. Token buckets allow small bursts but cap sustained abuse.
 */
export const rateLimiter = new RateLimiter(components.rateLimiter, {
  createTool: { kind: "token bucket", rate: 20, period: HOUR, capacity: 5 },
  requestLoan: { kind: "token bucket", rate: 30, period: HOUR, capacity: 5 },
  loanAction: { kind: "token bucket", rate: 60, period: MINUTE, capacity: 20 },
});

export type RateLimitName = "createTool" | "requestLoan" | "loanAction";

export async function enforceRateLimit(
  ctx: MutationCtx,
  name: RateLimitName,
  userId: Id<"users">,
): Promise<void> {
  const { ok, retryAfter } = await rateLimiter.limit(ctx, name, { key: userId });
  if (!ok) {
    const seconds = Math.ceil((retryAfter ?? 0) / 1000);
    throw appError("RATE_LIMITED", `Too many requests. Please try again in ${seconds}s.`);
  }
}
