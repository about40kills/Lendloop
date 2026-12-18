import { v } from "convex/values";
import { internalAction } from "./_generated/server";

/**
 * Delivers one outbox event to n8n. Full signed delivery with retries is
 * implemented in the automation phase; until then events stay "pending" in
 * the outbox, which is the safe default (nothing is lost).
 */
export const deliver = internalAction({
  args: { eventId: v.string() },
  handler: async () => {},
});
