import { configDefaults, defineConfig } from "vitest/config";

// These tests start many programs of their own. The computers of the checks are
// slower than one on a desk, so there fewer files run at once, with more time.
export default defineConfig({
  test: {
    // A starter has its own tests. They run in the product that is made of it.
    exclude: [...configDefaults.exclude, "starters/**"],
    ...(process.env.CI
      ? { maxWorkers: 2, testTimeout: 40_000, hookTimeout: 40_000 }
      : { testTimeout: 20_000, hookTimeout: 20_000 }),
  },
});
