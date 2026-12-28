import { expect, test, type Page } from "@playwright/test";

const PAGES = ["/design", "/design/customer", "/design/admin"];
const WIDTHS = [1440, 1200, 1024, 768, 390];

async function sidewaysScroll(page: Page) {
  return page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
}

for (const width of WIDTHS) {
  test.describe(`${width}px`, () => {
    test.use({ viewport: { width, height: 900 } });

    for (const path of PAGES) {
      test(`${path} has no sideways scroll or page errors`, async ({ page }) => {
        const errors: string[] = [];
        page.on("pageerror", (error) => errors.push(error.message));
        await page.goto(path);
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
        expect(await sidewaysScroll(page)).toBeLessThanOrEqual(0);
        expect(errors).toEqual([]);
      });
    }
  });
}

test.describe("app shell", () => {
  for (const [width, sidebar] of [
    [1440, 240],
    [1101, 240],
    [1100, 60],
    [768, 60],
    [641, 60],
  ] as const) {
    test(`sidebar is ${sidebar}px wide at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/design/customer");
      const box = await page.locator("aside").boundingBox();
      expect(box?.width).toBe(sidebar);
      // Icon-only items keep their accessible names.
      await expect(page.getByRole("link", { name: "Company settings" })).toBeVisible();
    });
  }

  test("phones get top navigation with 44px targets", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/design/customer");
    await expect(page.locator("aside")).toBeHidden();

    const header = page.getByRole("banner").first();
    const targets = [
      ...(await header.getByRole("link").all()),
      ...(await header.getByRole("button").all()),
      page.getByRole("button", { name: "Contact 3 new leads" }),
    ];
    expect(targets.length).toBeGreaterThanOrEqual(8);
    for (const target of targets) {
      const box = await target.boundingBox();
      expect(box?.height).toBeGreaterThanOrEqual(44);
      expect(box?.width).toBeGreaterThanOrEqual(44);
    }
  });

  test("admin phones navigate with a section menu", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/design/admin");
    await expect(page.getByLabel("Go to section")).toHaveValue("/admin");
  });

  test("log out asks first and can be dismissed by keyboard", async ({ page }) => {
    await page.goto("/design/customer");
    const logout = page.getByRole("button", { name: "Log out" });
    await logout.focus();
    await page.keyboard.press("Enter");
    const dialog = page.getByRole("alertdialog", { name: "Log out?" });
    await expect(dialog).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(logout).toBeFocused();
  });
});

test("phone cards stack long names above their details without overlap", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/design");
  const cells = page.getByRole("table", { name: "Long names" }).getByRole("cell");
  const name = await cells.nth(0).boundingBox();
  const detail = await cells.nth(1).boundingBox();
  expect(name && detail && name.y + name.height <= detail.y).toBe(true);
});

test("slot meter draws what it says", async ({ page }) => {
  await page.goto("/design");
  const meter = page.getByRole("img", { name: /^8 leads delivered/ });
  await expect(meter.locator('[data-slot-kind="guaranteed"]')).toHaveCount(6);
  await expect(meter.locator('[data-slot-kind="extra"]')).toHaveCount(2);
  await expect(meter.locator('[data-slot-kind="open"]')).toHaveCount(2);
});
