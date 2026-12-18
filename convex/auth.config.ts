import type { AuthConfig } from "convex/server";
import { env } from "./_generated/server";

/**
 * Convex verifies every Clerk-issued JWT against this issuer's JWKS.
 * `applicationID: "convex"` must match the `aud` claim that Clerk's Convex
 * integration adds to session tokens.
 */
export default {
  providers: [
    {
      domain: env.CLERK_JWT_ISSUER_DOMAIN,
      applicationID: "convex",
    },
  ],
} satisfies AuthConfig;
