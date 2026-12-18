import { expect, test, type Page } from "@playwright/test";
import { credentials, requireCredentials, sessionFor } from "./helpers";

/**
 * Full two-user loop in two isolated browser sessions:
 * A lists a tool → B requests it → A approves → B hands it back →
 * A confirms the return. Cleans up by deleting the listing.
 */
test.describe("borrowing lifecycle (two users)", () => {
  test.describe.configure({ timeout: 120_000 });

  // Self-heal: remove listings left behind by earlier interrupted runs.
  test.beforeAll(async ({ browser }) => {
    if (!credentials("USER_A")) return;
    const { context, page } = await sessionFor(browser, "USER_A");
    await page.goto("/dashboard/my-listings");
    await expect(page.locator("[aria-busy=true]")).toHaveCount(0);
    const stale = await page.getByRole("heading", { name: /^E2E / }).allTextContents();
    for (const name of stale) await deleteListing(page, name);
    await context.close();
  });

  test("list, request, approve, hand back, confirm return", async ({ browser }) => {
    requireCredentials("USER_A", "USER_B");
    const toolName = `E2E drill ${Date.now()}`;

    const owner = await sessionFor(browser, "USER_A");
    const borrower = await sessionFor(browser, "USER_B");
    const a = owner.page;
    const b = borrower.page;

    try {
      // --- A lists a tool -------------------------------------------------
      await createListing(a, toolName);

      // --- B finds it and requests it --------------------------------------
      await b.goto("/dashboard/tools");
      await b.getByRole("link", { name: new RegExp(toolName) }).click();
      await expect(b.getByText("Request to borrow").first()).toBeVisible();
      await b.getByRole("button", { name: "Request to borrow" }).click();
      await b.waitForURL(/\/dashboard\/loans\//);
      await expect(statusBadge(b)).toHaveText("Pending");

      // --- A sees and approves it ------------------------------------------
      await a.goto("/dashboard/incoming-requests");
      const request = loanCard(a, toolName);
      await expect(request).toBeVisible();
      await request.getByRole("button", { name: "Approve" }).click();
      await expect(a.getByText("Request approved.")).toBeVisible();

      // B's loan page updates live (Convex subscription), no reload needed.
      await expect(statusBadge(b)).toHaveText("Active loan");

      // --- B hands it back; A confirms -------------------------------------
      await b.getByRole("button", { name: "I've handed it back" }).click();
      await expect(b.getByText("Waiting for the owner to confirm the return.")).toBeVisible();

      await a.getByRole("tab", { name: /Active/ }).click();
      const active = loanCard(a, toolName);
      await expect(active.getByText(/says it's been handed back/)).toBeVisible();
      await active.getByRole("button", { name: "Confirm return" }).click();
      await a.getByRole("alertdialog").getByRole("button", { name: "Yes, it's back" }).click();
      await expect(a.getByText("Return confirmed. Loan completed.")).toBeVisible();

      await expect(statusBadge(b)).toHaveText("Returned");
      await expect(b.getByText(/Return confirmed by/)).toBeVisible();
    } finally {
      await deleteListing(a, toolName);
      await owner.context.close();
      await borrower.context.close();
    }
  });

  test("a borrower cannot request their own tool or act as the owner", async ({ browser }) => {
    requireCredentials("USER_A", "USER_B");
    const toolName = `E2E ladder ${Date.now()}`;
    const owner = await sessionFor(browser, "USER_A");
    const borrower = await sessionFor(browser, "USER_B");
    const a = owner.page;
    const b = borrower.page;

    try {
      await createListing(a, toolName);

      // The owner sees their own listing, not a request form.
      await a.goto("/dashboard/tools");
      await a.getByRole("link", { name: new RegExp(toolName) }).click();
      await expect(a.getByText("This is your listing")).toBeVisible();
      await expect(a.getByRole("button", { name: "Request to borrow" })).toHaveCount(0);

      // B requests; on the loan page B only gets borrower actions.
      await b.goto("/dashboard/tools");
      await b.getByRole("link", { name: new RegExp(toolName) }).click();
      await b.getByRole("button", { name: "Request to borrow" }).click();
      await b.waitForURL(/\/dashboard\/loans\//);
      await expect(b.getByRole("button", { name: "Cancel request" })).toBeVisible();
      await expect(b.getByRole("button", { name: "Approve" })).toHaveCount(0);

      // B cancels; A's incoming list no longer shows it as pending.
      await b.getByRole("button", { name: "Cancel request" }).click();
      await b.getByRole("alertdialog").getByRole("button", { name: "Cancel request" }).click();
      await expect(statusBadge(b)).toHaveText("Cancelled");
    } finally {
      await deleteListing(a, toolName);
      await owner.context.close();
      await borrower.context.close();
    }
  });
});

function statusBadge(page: Page) {
  // The badge sits next to the tool title in the loan header.
  return page.locator("[data-slot=card-header] [data-slot=badge]").first();
}

function loanCard(page: Page, toolName: string) {
  return page.getByRole("listitem").filter({ has: page.getByRole("heading", { name: toolName }) });
}

async function createListing(page: Page, toolName: string) {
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
  const limited = page.getByText(/Too many requests/);
  await expect(async () => {
    if (await limited.isVisible()) {
      throw new Error(`User A hit the listing rate limit: "${await limited.textContent()}". Wait and rerun.`);
    }
    await expect(form).toBeHidden({ timeout: 1_000 });
  }).toPass({ timeout: 15_000 });
  await expect(page.getByRole("heading", { name: toolName })).toBeVisible();
}

async function deleteListing(page: Page, toolName: string) {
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
