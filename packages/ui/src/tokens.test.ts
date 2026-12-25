import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { applyAppearance } from "./appearance.ts";
import { cssFiles, rulesOf } from "./test/css.ts";

// Name, light, dark. A second copy on purpose: a changed colour has to be meant.
const colours: [string, string, string][] = [
  ["bg", "#FAFAF8", "#17181B"],
  ["side", "#F2F1ED", "#1B1C20"],
  ["sideLine", "#E2E0DA", "#26272C"],
  ["panel", "#FFFFFF", "#1F2024"],
  ["line", "#E6E4DF", "#2C2D33"],
  ["ink", "#1C1C1A", "#E4E2DC"],
  ["ink2", "#45453F", "#B4B2AB"],
  ["ink3", "#5E5E58", "#9C9A94"],
  ["field", "#8A8982", "#70727B"],
  ["emFg", "#FFFFFF", "#17181B"],
  ["hover", "#E9E8E3", "#2A2B31"],
  ["sel", "#FFFFFF", "#2F3036"],
  ["selSh", "0 1px 3px rgba(28,28,26,.12)", "inset 0 0 0 1px #3A3C42"],
  ["chip", "#ECEBE6", "#2A2B31"],
  ["primBg", "#1C1C1A", "#3A3C42"],
  ["primFg", "#FAFAF8", "#E4E2DC"],
  ["primTint", "#ECEBE6", "#2A2B31"],
  ["primText", "#1C1C1A", "#E4E2DC"],
  ["ctaBg", "#9A4527", "#A9583A"],
  ["ctaFg", "#FFFFFF", "#FFF4EE"],
  ["emD", "#C05424", "#E8956B"],
  ["emT", "#A4461C", "#E8956B"],
  ["emTint", "#FBEEE7", "#2E2019"],
  ["emLine", "#EBCDBE", "#5A3424"],
  ["grD", "#1E7F4F", "#6DBA8C"],
  ["grT", "#1E6B44", "#7FC79B"],
  ["grTint", "#E7F3EC", "#1C2A22"],
  ["reT", "#9A2E1E", "#EF9A8C"],
  ["reTint", "#FBE6E2", "#2E1D1C"],
  ["amT", "#7A5300", "#E2BE72"],
  ["amTint", "#FBF0DC", "#2B2518"],
  ["blT", "#2F4F8A", "#9DB4E4"],
  ["blTint", "#E8EEF8", "#1D2431"],
  ["input", "#FFFFFF", "#1B1C20"],
  ["inputLine", "#B3B0A7", "#54565E"],
  ["shadow", "0 12px 32px rgba(28,28,26,.14)", "0 12px 32px rgba(0,0,0,.45)"],
  ["grey", "#A9A8A2", "#6A6963"],
];

// The formatter writes hex in lower case and spaces out rgba().
const plain = (value: string) =>
  value.toLowerCase().replace(/\s+/g, "").replace(/0\./g, ".");

const rules = rulesOf(
  readFileSync(join(import.meta.dirname, "tokens.css"), "utf8"),
);

function variables(selector: string): Record<string, string> {
  const rule = rules.find((r) => r.selector === selector);
  if (!rule) throw new Error(`no rule ${selector}`);
  return Object.fromEntries(
    rule.declarations
      .filter(([name]) => name.startsWith("--"))
      .map(([name, value]) => [name.slice(2), plain(value)]),
  );
}

const expected = (theme: 1 | 2) =>
  Object.fromEntries(colours.map((row) => [row[0], plain(row[theme])]));

describe("colours", () => {
  it("has the light theme on the root", () => {
    expect(variables(':root, [data-theme="light"]')).toEqual(expected(1));
  });

  it("has the dark theme when it is chosen", () => {
    expect(variables('[data-theme="dark"]')).toEqual(expected(2));
  });

  it("follows a dark computer unless a theme is chosen", () => {
    const selector = ':root:not([data-theme]), :root[data-theme="system"]';
    expect(variables(selector)).toEqual(expected(2));
    expect(rules.find((r) => r.selector === selector)?.at).toBe(
      "@media (prefers-color-scheme: dark)",
    );
  });

  it("tells the browser which scheme it is", () => {
    const schemes = rules.flatMap((r) =>
      r.declarations.filter(([name]) => name === "color-scheme"),
    );
    expect(schemes.map(([, value]) => value)).toEqual([
      "light",
      "dark",
      "dark",
    ]);
  });
});

describe("sizes", () => {
  it("has three text sizes", () => {
    for (const [size, percent] of [
      ["small", "92%"],
      ["default", "100%"],
      ["large", "112%"],
    ]) {
      const rule = rules.find(
        (r) => r.selector === `:root[data-text-size="${size}"]`,
      );
      expect(rule?.declarations).toEqual([["font-size", percent]]);
    }
  });

  it("writes text in rem, so that the size setting reaches it", () => {
    const sizes = allCss().flatMap((css) =>
      rulesOf(css).flatMap((r) =>
        r.declarations.filter(([name]) => name === "font-size"),
      ),
    );
    for (const [, value] of sizes) expect(value).toMatch(/(rem|%)$|^inherit$/);
  });

  it("has two densities and four radii", () => {
    const pad = (density: string) =>
      variables(`[data-density="${density}"]`)["row-pad"];
    expect(pad("compact")).not.toBe(pad("comfortable"));
    const root = variables(":root");
    expect(Object.keys(root).filter((n) => n.startsWith("radius"))).toEqual([
      "radius-6",
      "radius-10",
      "radius-12",
      "radius-full",
    ]);
  });
});

describe("applyAppearance", () => {
  it("sets and removes the attributes on the root", () => {
    const root = document.documentElement;
    applyAppearance({
      theme: "dark",
      textSize: "large",
      density: "compact",
      reducedMotion: true,
    });
    expect({ ...root.dataset }).toEqual({
      theme: "dark",
      textSize: "large",
      density: "compact",
      motion: "reduced",
    });
    applyAppearance({
      theme: "system",
      textSize: "default",
      density: "comfortable",
      reducedMotion: false,
    });
    expect(root.dataset.theme).toBe("system");
    expect(root.hasAttribute("data-motion")).toBe(false);
  });
});

function allCss(): string[] {
  return cssFiles().map((file) =>
    readFileSync(join(import.meta.dirname, file), "utf8"),
  );
}
