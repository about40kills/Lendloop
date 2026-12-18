import { expect, test, type Page } from "@playwright/test";
import { createListing, credentials, deleteListing, requireCredentials, sessionFor } from "./helpers";

/**
 * A member lists a tool. The public page shows it by name and category only,
 * with no owner details. An admin removes it with a reason, after which it
 * disappears for the public and for the owner, and the action is audited.
 */
test.describe("public privacy and admin moderation", () => {
  test.describe.configure({ timeout: 120_000 });

  test("public page lists a tool without owner details; admin removes it", async ({ browser }) => {
    requireCredentials("USER_A", "ADMIN");
    const toolName = `E2E ladder ${Date.now()}`;
    const ownerEmail = credentials("USER_A")!.email;

    const owner = await sessionFor(browser, "USER_A");
    const admin = await sessionFor(browser, "ADMIN");
    const visitorContext = await browser.newContext();
    const visitor = await visitorContext.newPage();
    try {
      await createListing(owner.page, toolName);

      // Anonymous visitor: the tool is listed, but nothing identifies its owner.
      await visitor.goto("/");
      const list = visitor.getByTestId("public-tool-list");
      await expect(list.getByText(toolName)).toBeVisible();
      const publicText = (await visitor.locator("body").innerText()).toLowerCase();
      expect(publicText).not.toContain(ownerEmail.toLowerCase());
      expect(publicText).not.toContain(ownerEmail.split("@")[0].toLowerCase());
      expect(publicText).not.toMatch(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/);

      // Admin removes the listing with a reason.
      const a = admin.page;
      await a.goto("/admin/listings");
      const row = a.getByRole("row").filter({ hasText: toolName });
      await expect(row).toBeVisible();
      await row.getByRole("button", { name: `Remove ${toolName}` }).click();
      const dialog = a.getByRole("alertdialog");
      await dialog.getByLabel(/Reason/).fill("E2E moderation check");
      await dialog.getByRole("button", { name: "Remove listing" }).click();
      await expect(a.getByText("Listing removed.")).toBeVisible();
      await expect(row.getByText("removed", { exact: true })).toBeVisible();
      await expect(row.getByText("E2E moderation check")).toBeVisible();

      // Recorded in the audit log on the admin overview.
      await a.goto("/admin");
      await expect(a.getByText(new RegExp(escapeRegExp(toolName))).first()).toBeVisible();

      // Gone for the public (live update) and from the owner's listings.
      await expect(list.getByText(toolName)).toHaveCount(0);
      await expectNotInMyListings(owner.page, toolName);
    } finally {
      await deleteListing(owner.page, toolName); // no-op if the admin removal worked
      await visitorContext.close();
      await owner.context.close();
      await admin.context.close();
    }
  });
});

async function expectNotInMyListings(page: Page, toolName: string) {
  await page.goto("/dashboard/my-listings");
  await expect(page.locator("[aria-busy=true]")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: toolName })).toHaveCount(0);
}

function escapeRegExp(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
