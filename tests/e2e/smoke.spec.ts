import { expect, test } from "@playwright/test";
import { BRAND_NAME } from "../../src/lib/brand";

test("home page loads with the product name and no sideways scroll", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });

  await page.goto("/");

  await expect(page).toHaveTitle(BRAND_NAME);
  await expect(page.getByRole("heading", { level: 1, name: BRAND_NAME })).toBeVisible();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  expect(errors).toEqual([]);
});
