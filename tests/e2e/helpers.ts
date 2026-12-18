import { expect, test, type Browser, type Page } from "@playwright/test";
import { loadEnvConfig } from "@next/env";
import { clerk } from "@clerk/testing/playwright";

loadEnvConfig(process.cwd());

export type Persona = "USER_A" | "USER_B" | "ADMIN";

/**
 * Only the email is needed: sign-in uses a Clerk backend sign-in token
 * (ticket strategy, via CLERK_SECRET_KEY). Password sign-in can't be
 * automated here because Clerk's Client Trust demands an emailed code
 * on every new browser.
 */
export function credentials(who: Persona) {
  const email = process.env[`E2E_${who}_EMAIL`];
  return email ? { email } : null;
}

/** Skip the current test unless every persona it needs has credentials. */
export function requireCredentials(...who: Persona[]) {
  const missing = who.filter((w) => !credentials(w));
  test.skip(missing.length > 0, `Missing E2E credentials for: ${missing.join(", ")}`);
}

/** Sign in through Clerk as `who`, then land on the signed-in dashboard. */
export async function signIn(page: Page, who: Persona) {
  const { email } = credentials(who)!;
  await page.goto("/");
  await clerk.signIn({ page, emailAddress: email });
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/dashboard/);
  // The shell (with its "Dashboard" nav) renders once the Convex user is synced.
  await expect(page.getByRole("link", { name: "My listings" }).first()).toBeVisible({ timeout: 20_000 });
}

/** A fresh, isolated browser session (own cookies) signed in as `who`. */
export async function sessionFor(browser: Browser, who: Persona) {
  const context = await browser.newContext();
  const page = await context.newPage();
  await signIn(page, who);
  return { context, page };
}
