import { expect, test } from "@playwright/test";
import { BRAND_NAME } from "../../src/lib/brand";

test("the site opens on the sign-in page without errors", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });

  await page.goto("/");

  await expect(page).toHaveTitle(`Sign in · ${BRAND_NAME}`);
  await expect(page.getByRole("heading", { level: 1, name: "Sign in" })).toBeVisible();
  expect(errors).toEqual([]);
});
