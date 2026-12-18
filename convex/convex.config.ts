import { defineApp } from "convex/server";
import { v } from "convex/values";

/**
 * Typed, deploy-time-validated environment variables.
 * Set them with `npx convex env set NAME value` — never in source control.
 */
const app = defineApp({
  env: {
    /** Clerk Frontend API URL, e.g. https://verb-noun-00.clerk.accounts.dev */
    CLERK_JWT_ISSUER_DOMAIN: v.string(),
    /** n8n webhook that receives signed notification events. Optional so the
     *  app keeps working (events queue in the outbox) when n8n is not set up. */
    N8N_WEBHOOK_URL: v.optional(v.string()),
    /** HMAC key for Convex → n8n requests. */
    N8N_WEBHOOK_SECRET: v.optional(v.string()),
    /** HMAC key for n8n → Convex requests (separate key per direction). */
    N8N_INBOUND_SECRET: v.optional(v.string()),
    /** Public URL of the web app, used for links in notifications. */
    APP_BASE_URL: v.optional(v.string()),
  },
});

export default app;
