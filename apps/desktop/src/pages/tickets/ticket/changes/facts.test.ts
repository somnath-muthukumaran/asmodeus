import { describe, expect, it } from "vitest";
import { example, patch } from "./example.ts";
import { diffOf, linesOf, plainly, protectedWords, unfolded } from "./facts.ts";

describe("the lines of a diff", () => {
  it("numbers both sides and counts what is left out between hunks", () => {
    expect(linesOf(patch)).toEqual([
      { kind: "same", before: 1, after: 1, text: "first" },
      { kind: "removed", before: 2, text: "second old" },
      { kind: "added", after: 2, text: "second new" },
      { kind: "added", after: 3, text: "<img src=x onerror=alert(1)>" },
      { kind: "same", before: 3, after: 4, text: "third" },
      { kind: "gap", count: 16 },
      { kind: "removed", before: 20, text: "left ‮ right" },
      { kind: "added", after: 21, text: "left right" },
    ]);
  });

  it("takes a line that begins like a header for a line", () => {
    expect(linesOf("--- a/x\n+++ b/x\n@@ -1 +1 @@\n--- a\n+++ b\n")).toEqual([
      { kind: "removed", before: 1, text: "-- a" },
      { kind: "added", after: 1, text: "++ b" },
    ]);
  });

  it("folds long runs of unchanged lines", () => {
    const same = (n: number) =>
      Array.from({ length: n }, (_, i) => ` line ${i}`).join("\n");
    const lines = linesOf(
      `@@ -1,41 +1,41 @@\n${same(20)}\n-a\n+b\n${same(20)}`,
    );
    expect(
      lines.map((l) => (l.kind === "fold" ? l.lines.length : l.kind)),
    ).toEqual([
      17,
      ..."sss".split("").map(() => "same"),
      "removed",
      "added",
      ..."sss".split("").map(() => "same"),
      17,
    ]);
  });

  it("handles a new and a deleted file", () => {
    expect(linesOf("@@ -0,0 +1,2 @@\n+a\n+b")).toHaveLength(2);
    expect(linesOf("@@ -1,2 +0,0 @@\n-a\n-b")).toHaveLength(2);
  });
});

describe("plain words", () => {
  it("takes out file names, paths and code", () => {
    const plain = plainly(example());
    expect(
      plain("In src/refunds/service.ts:16 and api.gen.ts, `a > b` fails."),
    ).toBe("In a file and a file, some code fails.");
    expect(plain("See lib/money/round.ts and Cargo.lock.")).toBe(
      "See a file and a file.",
    );
    expect(plain("Read change-1-app.patch and App.js for Node.js 22.")).toBe(
      "Read a file and a file for Node.js 22.",
    );
    expect(plain("Refunds work, e.g. in part.")).toBe(
      "Refunds work, e.g. in part.",
    );
  });

  it("names who must say yes", () => {
    expect(protectedWords(["lead", "admin"], false)).toBe(
      "Protected · needs a yes from Lead or Admin",
    );
    expect(protectedWords(["lead"], true)).toBe("Protected · needs your yes");
  });
});

describe("the difference between two texts", () => {
  const kinds = (before: string, text: string) =>
    diffOf(before, text).map((l) =>
      l.kind === "fold" || l.kind === "gap" ? l.kind : `${l.kind} ${l.text}`,
    );

  it("keeps what both have", () => {
    expect(kinds("a\nb\nc\n", "a\nx\nc\nd\n")).toEqual([
      "same a",
      "removed b",
      "added x",
      "same c",
      "added d",
    ]);
  });

  it("is all added for a new file", () => {
    expect(kinds("", "a\nb\n")).toEqual(["added a", "added b"]);
  });

  it("takes a commented line out of a fold", () => {
    const text = `${Array.from({ length: 20 }, (_, i) => i).join("\n")}\n`;
    const lines = unfolded(diffOf(text, `${text}end\n`), new Set([5]));
    expect(lines.some((l) => "after" in l && l.after === 5)).toBe(true);
  });
});
