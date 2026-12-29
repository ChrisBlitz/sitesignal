import { defineConfig, devices } from "@playwright/test";

import { FAKE_RESEND_URL, SENDING_SECRET } from "./tests/helpers/fake-resend";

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
    env: {
      ENABLE_DESIGN_REFERENCE: "1",
      // Report email goes to a stand-in on this machine, whatever .env.local says.
      RESEND_BASE_URL: FAKE_RESEND_URL,
      RESEND_API_KEY: "re_test_stand_in",
      REPORT_SENDING_SECRET: SENDING_SECRET,
      EMAIL_FROM: "SiteSignal <reports@test.example>",
    },
    timeout: 180_000,
  },
});
