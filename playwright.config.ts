import { defineConfig, devices } from "@playwright/test";

const PORT = 3100;
const baseURL = `http://localhost:${PORT}`;

export default defineConfig({
  testDir: "./tests/e2e",
  forbidOnly: Boolean(process.env.CI),
  use: { baseURL, trace: "retain-on-failure" },
  // Specs set their own viewport widths.
  projects: [
    {
      name: "chromium",
      testIgnore: /-faults\.spec\.ts/,
      use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } },
    },
    // Tests that disturb shared state run by themselves once the others finish.
    {
      name: "faults",
      testMatch: /-faults\.spec\.ts/,
      dependencies: ["chromium"],
      use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } },
    },
  ],
  // Tests run against a production build, never a dev server left running by someone else.
  webServer: {
    command: `pnpm build && pnpm start --port ${PORT}`,
    url: baseURL,
    reuseExistingServer: false,
    // The reference pages are off in normal production builds.
    env: { ENABLE_DESIGN_REFERENCE: "1" },
    timeout: 180_000,
  },
});
