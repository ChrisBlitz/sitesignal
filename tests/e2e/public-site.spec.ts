import { expect, test } from "@playwright/test";

// The marketing pages are drafts and stay off unless PUBLIC_SITE=1.
test("the public pages are off by default", async ({ page }) => {
  for (const path of ["/privacy", "/terms"]) {
    expect((await page.goto(path))!.status()).toBe(404);
  }
  await page.goto("/");
  await expect(page).toHaveURL("/login");
});
