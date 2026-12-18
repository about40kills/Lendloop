import { loadEnvConfig } from "@next/env";
import { clerkSetup } from "@clerk/testing/playwright";

/**
 * Loads .env.local the same way Next.js does, then fetches a Clerk testing
 * token so automated sign-ins bypass bot protection (dev instances only).
 */
export default async function globalSetup() {
  loadEnvConfig(process.cwd());
  await clerkSetup();
}
