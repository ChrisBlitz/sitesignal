import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      "server-only": fileURLToPath(new URL("./tests/helpers/server-only.ts", import.meta.url)),
    },
  },
  test: {
    include: ["tests/unit/**/*.test.ts", "tests/integration/**/*.test.ts"],
    // Database tests make dozens of round trips and share one local database
    // across files. Alone they finish in under a second; on a busy machine the
    // longest pass 4 seconds and went over the 5-second default now and then.
    testTimeout: 20_000,
  },
});
