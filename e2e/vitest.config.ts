import { defineConfig } from "vitest/config";

export default defineConfig({
  // The files in tests/ need a browser and have their own command.
  test: { include: ["*.test.ts"], testTimeout: 300_000 },
});
