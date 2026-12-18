import { expect, test } from "@playwright/test";
import { requireCredentials, signIn } from "./helpers";

test.describe("access control", () => {
  test("anonymous visitors are sent to sign-in @mobile", async ({ page }) => {
    await page.goto("/dashboard");
    await expect(page).toHaveURL(/\/sign-in/);
    await page.goto("/admin");
    await expect(page).toHaveURL(/\/sign-in/);
  });

  test("public home page loads for anonymous visitors @mobile", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("main")).toBeVisible();
  });

  test("a member is refused the admin area", async ({ page }) => {
    requireCredentials("USER_A");
    await signIn(page, "USER_A");
    await page.goto("/admin");
    await expect(page.getByText("Administrators only")).toBeVisible();
    await expect(page.getByText("Admin overview")).toHaveCount(0);
  });

  test("an admin can open every admin page", async ({ page }) => {
    requireCredentials("ADMIN");
    await signIn(page, "ADMIN");
    for (const [path, heading] of [
      ["/admin", "Admin overview"],
      ["/admin/listings", "All listings"],
      ["/admin/loans", "All loans"],
      ["/admin/users", "Users"],
    ] as const) {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
    }
  });
});
