// Sample data and the test tools never get into what is released.
import { execFileSync } from "node:child_process";
import { globSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build } from "vite";
import { afterAll, expect, test } from "vitest";

const server = join(import.meta.dirname, "../apps/server");
const desktop = join(import.meta.dirname, "../apps/desktop");
const out = mkdtempSync(join(tmpdir(), "asmodeus-release-"));
afterAll(() => rmSync(out, { recursive: true, force: true }));

const go = (...args: string[]) =>
  execFileSync("go", args, { cwd: server, encoding: "utf8" });

test("the server is built without the sample data", () => {
  expect(go("list", "-deps", ".")).not.toContain("apps/server/dev");
  const binary = join(out, "server");
  go("build", "-o", binary, ".");
  expect(readFileSync(binary).includes("Northwind")).toBe(false);
});

test("the runner does not load its sample", () => {
  const found = new Set([
    join(import.meta.dirname, "../apps/runner/src/main.ts"),
  ]);
  // A set also gives what is added while it is walked.
  for (const file of found)
    for (const [, name] of readFileSync(file, "utf8").matchAll(
      /(?:\bfrom|\bimport)\s*\(?\s*"(\.[^"]+)"/g,
    ))
      found.add(join(file, "..", name as string));
  expect(found.size).toBeGreaterThan(5);
  expect([...found].filter((file) => file.includes("runner/dev/"))).toEqual([]);
});

test("the pages are built without a way for tests to reach a server", async () => {
  // Vitest sets this, and a release is not built as a test.
  const before = process.env.NODE_ENV;
  process.env.NODE_ENV = "production";
  try {
    await build({
      root: desktop,
      configFile: join(desktop, "vite.config.ts"),
      logLevel: "error",
      build: { outDir: join(out, "pages") },
    });
  } finally {
    process.env.NODE_ENV = before;
  }
  const files = globSync(join(out, "pages/**/*.{js,css,html}"));
  expect(files.length).toBeGreaterThan(1);
  for (const file of files) {
    const text = readFileSync(file, "utf8");
    expect(text, file).not.toContain("asmodeusTest");
    expect(text, file).not.toContain("Northwind");
  }
});
