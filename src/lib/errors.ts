import { ConvexError } from "convex/values";

/**
 * Turn any thrown value into a safe message for a toast. Only messages from
 * our own ConvexError payloads are shown verbatim; anything else (network
 * errors, unexpected server errors) gets a generic message.
 */
export function errorMessage(error: unknown, fallback = "Something went wrong. Please try again."): string {
  if (error instanceof ConvexError) {
    const data = error.data as { message?: unknown } | undefined;
    if (data && typeof data.message === "string") return data.message;
  }
  return fallback;
}
