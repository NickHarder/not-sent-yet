/**
 * vitest's settings for the end-to-end test alone (`npm run e2e`): the built extension in Chromium,
 * with the time a browser needs to start.
 */
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/**/*.e2e.ts"],
    environment: "node",
    testTimeout: 60_000,
    hookTimeout: 60_000,
    // Each file has its own browser; more than three at once would crowd a small machine.
    maxWorkers: 3,
  },
});
