import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { source } from "./test/css.ts";

const manifest = JSON.parse(
  readFileSync(join(source, "..", "package.json"), "utf8"),
);

describe("the gallery stays out of a release", () => {
  it("is not imported by the kit", () => {
    const files = readdirSync(source, { recursive: true, encoding: "utf8" })
      .filter((f) => /\.(tsx?|css)$/.test(f))
      .filter((f) => !f.endsWith(".test.ts") && !f.endsWith(".test.tsx"));
    for (const file of files) {
      expect(readFileSync(join(source, file), "utf8"), file).not.toMatch(
        /(from|import)\s*\(?\s*["'][^"']*gallery/,
      );
    }
  });

  it("is not exported", () => {
    for (const path of Object.values<string>(manifest.exports)) {
      expect(path).toMatch(/^\.\/src\//);
    }
  });

  it("is neither built nor started with the app", () => {
    expect(manifest.scripts).not.toHaveProperty("start");
    expect(manifest.scripts).not.toHaveProperty("build");
  });
});
