import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { source } from "./test/css.ts";

const read = (folder: string, only: RegExp) =>
  readdirSync(folder, { recursive: true, encoding: "utf8" })
    .filter((file) => only.test(file) && !/\.test\.tsx?$/.test(file))
    .map((file) => [file, readFileSync(join(folder, file), "utf8")] as const);

const kit = read(source, /\.tsx?$/).filter(
  ([file]) => !file.startsWith("test"),
);

describe("the kit stands alone", () => {
  it("takes only React, Radix, Markdown and its own files", () => {
    expect(kit.length).toBeGreaterThan(30);
    for (const [file, code] of kit) {
      for (const [, from = ""] of code.matchAll(
        /(?:from|import)\s*\(?\s*["']([^"']+)["']/g,
      )) {
        expect(
          [
            "react",
            "react-dom",
            "radix-ui",
            "react-markdown",
            "remark-gfm",
          ].includes(from) || /^\.\.?\//.test(from),
          `${file}: ${from}`,
        ).toBe(true);
        expect(from, file).not.toMatch(/apps\/|contracts|gallery/);
      }
    }
  });

  it("sends no request and stores nothing", () => {
    for (const [file, code] of kit) {
      expect(code, file).not.toMatch(
        /\bfetch\(|XMLHttpRequest|WebSocket|EventSource|sendBeacon|localStorage|sessionStorage|indexedDB|document\.cookie/,
      );
    }
  });

  it("holds no sample words of the gallery", () => {
    const words = new Set(
      read(join(source, "..", "gallery"), /\.tsx$/).flatMap(([, code]) =>
        [
          ...code.matchAll(
            /"([^"\n]* [^"\n]*)"|>\s*([^<>{}]*\w \w[^<>{}]*?)\s*</g,
          ),
        ]
          .map((m) => (m[1] ?? m[2] ?? "").trim())
          .filter((text) => /[A-Za-z]{2,} \w/.test(text)),
      ),
    );
    expect(words.size).toBeGreaterThan(10);
    for (const [file, code] of kit) {
      const plain = code.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
      for (const text of words) {
        expect(plain.includes(text), `${file}: ${text}`).toBe(false);
      }
    }
  });
});
