import { defineConfig } from "vitest/config";

// Runs the gallery in WebKit, which the desktop app uses. Once for each
// computer: pnpm --filter @asmodeus/ui exec playwright install webkit
export default defineConfig({
  test: {
    root: import.meta.dirname,
    globalSetup: "./server.ts",
    testTimeout: 20_000,
    hookTimeout: 30_000,
  },
});
