import { expect, test, type Page } from "@playwright/test";
import { createListing, deleteListing, requireCredentials, sessionFor } from "./helpers";

/**
 * Captures the README screenshots into docs/screenshots. Opt-in:
 *   CAPTURE_SCREENSHOTS=1 npx playwright test screenshots --project desktop-chromium
 * Email addresses are replaced on the page before every capture, so no
 * personal data ends up in the images.
 */
const OUT = "docs/screenshots";

test.describe("screenshots", () => {
  test.skip(!process.env.CAPTURE_SCREENSHOTS, "Set CAPTURE_SCREENSHOTS=1 to capture screenshots");
  test.describe.configure({ timeout: 180_000 });
  test.use({ viewport: { width: 1440, height: 900 } });

  test("capture app screens", async ({ browser, page }) => {
    requireCredentials("USER_A", "USER_B", "ADMIN");

    // Public pages.
    await page.goto("/");
    await expect(page.getByTestId("public-tool-list")).toBeVisible();
    await shot(page, "01-landing", { fullPage: true });
    await page.goto("/sign-in");
    await expect(page.getByRole("heading").first()).toBeVisible();
    await page.waitForTimeout(1500);
    await shot(page, "02-sign-in");

    const toolName = "Cordless drill (demo)";
    const owner = await sessionFor(browser, "USER_A");
    const borrower = await sessionFor(browser, "USER_B");
    const admin = await sessionFor(browser, "ADMIN");
    const a = owner.page;
    const b = borrower.page;
    for (const p of [a, b, admin.page]) await p.setViewportSize({ width: 1440, height: 900 });

    let loanUrl: string | null = null;
    await cleanupDemo(a, b, toolName);
    try {
      await createListing(a, toolName);
      await settle(a);
      await shot(a, "03-my-listings");

      await b.goto("/dashboard/tools");
      await settle(b);
      await shot(b, "04-browse-tools");
      await b.getByRole("link", { name: new RegExp(escapeRegExp(toolName)) }).click();
      await expect(b.getByRole("button", { name: "Request to borrow" })).toBeVisible();
      await settle(b);
      await shot(b, "05-tool-detail-request");
      await b.getByRole("button", { name: "Request to borrow" }).click();
      await b.waitForURL(/\/dashboard\/loans\//);
      loanUrl = b.url();

      await a.goto("/dashboard/incoming-requests");
      const card = a.getByRole("listitem").filter({ has: a.getByRole("heading", { name: toolName }) });
      await expect(card).toBeVisible();
      await settle(a);
      await shot(a, "06-incoming-requests");
      await card.getByRole("button", { name: "Approve" }).click();
      await expect(a.getByText("Request approved.")).toBeVisible();

      // Let the outbox deliver through n8n so the activity feed shows results.
      await b.waitForTimeout(6000);
      await settle(b);
      await shot(b, "07-loan-activity", { fullPage: true });

      await b.goto("/dashboard");
      await settle(b);
      await shot(b, "08-member-dashboard");

      const ad = admin.page;
      await ad.goto("/admin");
      await settle(ad);
      await shot(ad, "09-admin-overview", { fullPage: true });
      await ad.goto("/admin/listings");
      await settle(ad);
      await shot(ad, "10-admin-listings");
      await ad.goto("/admin/users");
      await settle(ad);
      await shot(ad, "11-admin-users");

    } finally {
      // Finish the loan (if any) so the listing can be deleted.
      if (loanUrl) await finishLoan(a, b, loanUrl, toolName);
      await deleteListing(a, toolName);
      await owner.context.close();
      await borrower.context.close();
      await admin.context.close();
    }
  });
});

/** Remove leftovers from an interrupted earlier run. */
async function cleanupDemo(owner: Page, borrower: Page, toolName: string) {
  await borrower.goto("/dashboard/my-requests");
  await expect(borrower.getByRole("tab").first()).toBeVisible({ timeout: 15_000 });
  await settle(borrower);
  const hrefs = new Set<string>();
  for (const tab of await borrower.getByRole("tab").all()) {
    await tab.click();
    await settle(borrower);
    const links = borrower
      .getByRole("tabpanel")
      .getByRole("listitem")
      .filter({ has: borrower.getByRole("heading", { name: toolName }) })
      .getByRole("link", { name: "Details" });
    for (const l of await links.all()) {
      const href = await l.getAttribute("href");
      if (href?.includes("/dashboard/loans/")) hrefs.add(href);
    }
  }
  for (const href of hrefs) await finishLoan(owner, borrower, href, toolName);
  await owner.goto("/dashboard/my-listings");
  await expect(owner.getByRole("heading", { level: 1, name: "My listings" })).toBeVisible({ timeout: 15_000 });
  await settle(owner);
  const del = owner.getByRole("button", { name: `Delete ${toolName}` });
  for (let i = await del.count(); i > 0; i--) {
    await del.first().click();
    await owner.getByRole("alertdialog").getByRole("button", { name: "Delete listing" }).click();
    await expect(owner.getByRole("alertdialog")).toBeHidden(); // stays open if the delete is refused
  }
}

/** Best effort: borrower hands back, owner confirms. Skips finished loans. */
async function finishLoan(owner: Page, borrower: Page, loanUrl: string, toolName: string) {
  try {
    await owner.goto(loanUrl);
    await expect(owner.getByRole("heading", { level: 1 })).toBeVisible({ timeout: 15_000 });
    const confirm = owner.getByRole("button", { name: "Confirm return" });
    if (!(await confirm.isVisible())) return; // pending/finished: nothing to do
    await borrower.goto(loanUrl);
    await borrower
      .getByRole("button", { name: "I've handed it back" })
      .click({ timeout: 10_000 })
      .catch(() => {});
    await confirm.click();
    await owner.getByRole("alertdialog").getByRole("button", { name: "Yes, it's back" }).click();
    await expect(owner.getByText("Returned", { exact: true }).first()).toBeVisible();
  } catch (e) {
    console.warn(`Could not finish the demo loan for "${toolName}": ${(e as Error).message.split("\n")[0]}`);
  }
}

async function settle(page: Page) {
  await expect(page.locator("[aria-busy=true]:visible")).toHaveCount(0, { timeout: 15_000 });
  await page.waitForTimeout(500);
}

/**
 * Test accounts' display names are their email local parts, so they are
 * swapped for neutral names too.
 */
const NAME_SWAPS: [string, string][] = (
  [
    ["E2E_USER_A_EMAIL", "Kwame"],
    ["E2E_USER_B_EMAIL", "Esi"],
  ] as const
)
  .map(([key, alias]) => [process.env[key]?.split("@")[0] ?? "", alias] as [string, string])
  .filter(([local]) => local.length > 0);

/** Hide dev-only overlays, replace emails and test-account names, then capture. */
async function shot(page: Page, name: string, opts: { fullPage?: boolean } = {}) {
  await page.evaluate((swaps) => {
    document.querySelectorAll("nextjs-portal").forEach((el) => ((el as HTMLElement).style.display = "none"));
    const walker0 = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walker0.nextNode(); n; n = walker0.nextNode()) {
      let v = n.nodeValue ?? "";
      for (const [from, to] of swaps) v = v.split(from).join(to);
      if (v !== n.nodeValue) n.nodeValue = v;
    }
    const re = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (n.nodeValue && re.test(n.nodeValue)) n.nodeValue = n.nodeValue.replace(re, "member@example.com");
      re.lastIndex = 0;
    }
    document.querySelectorAll("input").forEach((i) => {
      if (re.test(i.value)) i.value = "member@example.com";
      re.lastIndex = 0;
    });
  }, NAME_SWAPS);
  await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: opts.fullPage ?? false });
}

function escapeRegExp(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
