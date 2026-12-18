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

export async function createListing(page: Page, toolName: string) {
  await page.goto("/dashboard/my-listings");
  await expect(page.locator("[aria-busy=true]")).toHaveCount(0);
  await page.getByRole("button", { name: "List a tool" }).first().click();
  const form = page.getByRole("dialog", { name: "List a tool" });
  // Wait for the open animation to settle: the name field autofocuses.
  await expect(form.getByLabel("Tool name")).toBeFocused();
  await form.getByLabel("Tool name").fill(toolName);
  await form.getByLabel("Description").fill("Created by the Playwright E2E suite.");
  await form.getByRole("button", { name: "List tool" }).click();
  // The app caps listing creation per user (burst 5, then 1 per 3 min).
  // Race the dialog closing against the error toast, which disappears after a
  // few seconds, so polling for it afterwards can miss it.
  const limited = page.getByText(/Too many requests/).first();
  const outcome = await Promise.race([
    form
      .waitFor({ state: "hidden", timeout: 15_000 })
      .then(() => "created" as const)
      .catch(() => "timeout" as const),
    limited
      .waitFor({ state: "visible", timeout: 15_000 })
      .then(() => "limited" as const)
      .catch(() => "timeout" as const),
  ]);
  if (outcome === "limited") {
    throw new Error(
      `Listing creation hit the app's rate limit ("${await limited.textContent().catch(() => "")}"). ` +
        "Each suite run creates 3 listings as USER_A; wait a few minutes and rerun.",
    );
  }
  await expect(form).toBeHidden();
  await expect(page.getByRole("heading", { name: toolName })).toBeVisible();
}

export async function deleteListing(page: Page, toolName: string) {
  try {
    await page.goto("/dashboard/my-listings");
    const del = page.getByRole("button", { name: `Delete ${toolName}` });
    // Wait for the list to load; count() alone would race the skeleton.
    await expect(page.locator("[aria-busy=true]")).toHaveCount(0);
    if ((await del.count()) === 0) return;
    await del.click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Delete listing" }).click();
    await expect(page.getByRole("heading", { name: toolName })).toHaveCount(0);
  } catch {
    // Cleanup is best effort; never mask the real test failure.
  }
}
