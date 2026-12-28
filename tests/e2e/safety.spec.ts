import { expect, test } from "@playwright/test";

test("Try again loads the failed page again", async ({ page }) => {
  await page.goto(`/design/retry?key=${Date.now()}`);
  await expect(page.getByText("We couldn't load this page")).toBeVisible();
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("heading", { name: "Loaded" })).toBeVisible();
});

test("pages can't be framed or sniffed, and don't leak paths in referrers", async ({ request }) => {
  for (const path of ["/login", "/auth/confirm?token_hash=x&type=email", "/favicon.ico"]) {
    const headers = (await request.get(path)).headers();
    expect(headers["content-security-policy"]).toContain("frame-ancestors 'none'");
    expect(headers["x-frame-options"]).toBe("DENY");
    expect(headers["x-content-type-options"]).toBe("nosniff");
    expect(headers["referrer-policy"]).toBe("strict-origin-when-cross-origin");
  }
});
