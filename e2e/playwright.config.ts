import { defineConfig, devices } from "playwright/test";

export default defineConfig({
  testDir: "tests",
  // The pictures for a person are kept beside this, in results/.
  outputDir: "results/run",
  globalSetup: "./global-setup.ts",
  workers: 2,
  fullyParallel: true,
  timeout: 60_000,
  projects: [
    { name: "webkit", use: devices["Desktop Safari"] },
    { name: "chromium", use: devices["Desktop Chrome"] },
  ],
});
