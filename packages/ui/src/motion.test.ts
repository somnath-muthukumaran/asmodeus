import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { cssFiles, type Rule, rulesOf, source } from "./test/css.ts";

const read = (file: string) => readFileSync(join(source, file), "utf8");
const moves = ([name]: [string, string]) =>
  /^(animation|transition)/.test(name);
const off = [
  ["animation", "none !important"],
  ["transition", "none !important"],
];

describe("reduced motion", () => {
  const tokens = rulesOf(read("tokens.css"));
  const stops = (rule: Rule | undefined) =>
    expect(rule?.declarations).toEqual(off);

  it("switches everything off when the computer asks for it", () => {
    const rule = tokens.find(
      (r) => r.at === "@media (prefers-reduced-motion: reduce)",
    );
    expect(rule?.selector).toBe("*, *::before, *::after");
    stops(rule);
  });

  it("switches everything off when the app setting asks for it", () => {
    const rule = tokens.find(
      (r) => !r.at && r.selector.startsWith('[data-motion="reduced"],'),
    );
    expect(rule?.selector).toBe(
      '[data-motion="reduced"], [data-motion="reduced"] *, [data-motion="reduced"] *::before, [data-motion="reduced"] *::after',
    );
    stops(rule);
  });

  it("is not overruled by any stylesheet", () => {
    let moving = 0;
    for (const file of cssFiles().filter((f) => f !== "tokens.css")) {
      for (const rule of rulesOf(read(file))) {
        for (const [name, value] of rule.declarations.filter(moves)) {
          moving++;
          expect(value, `${file} ${name}`).not.toContain("!important");
        }
      }
    }
    // The spinner and the switch. Without them this test would prove nothing.
    expect(moving).toBeGreaterThanOrEqual(2);
  });

  it("has no movement made in code", () => {
    const code = readdirSync(source, { recursive: true, encoding: "utf8" })
      .filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f))
      .filter((f) => !f.startsWith("test/"));
    for (const file of code) {
      expect(read(file), file).not.toMatch(
        /requestAnimationFrame|\.animate\(|setInterval|animation:|transition:|scrollBehavior/,
      );
    }
  });
});
