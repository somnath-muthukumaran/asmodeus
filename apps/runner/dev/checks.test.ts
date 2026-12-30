import { expect, test } from "vitest";
import { createMadeUpChecks } from "./checks.ts";

test("every answer is seen, and in the end each tool works", async () => {
  const check = createMadeUpChecks(0);
  const found = new Set<string>();
  for (const tool of ["claude", "codex", "opencode"]) {
    let last = "";
    for (let i = 0; i < 4; i++) {
      last = (await check(tool)).found;
      found.add(last);
    }
    expect(last).toBe("works");
  }
  expect([...found].sort()).toEqual([
    "failed",
    "needs_sign_in",
    "not_installed",
    "works",
  ]);
});
