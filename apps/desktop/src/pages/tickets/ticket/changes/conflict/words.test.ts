import { describe, expect, it } from "vitest";
import { conflictPage, isMarked, joined, sideOf } from "./words.ts";

const merged = [
  "# Refunds",
  "=======",
  "<<<<<<< ticket",
  "pay(amount)",
  "||||||| before",
  "pay()",
  "=======",
  "pay({ later: true })",
  ">>>>>>> main",
  "end",
  "<<<<<<< ticket",
  "=======",
  "log()",
  ">>>>>>> main",
  "",
].join("\n");

describe("the result", () => {
  it("has both sides, or one of them, at each place", () => {
    expect(joined(merged, "both")).toBe(
      "# Refunds\n=======\npay(amount)\npay({ later: true })\nend\nlog()\n",
    );
    expect(joined(merged, "ticket")).toBe(
      "# Refunds\n=======\npay(amount)\nend\n",
    );
    expect(joined(merged, "main")).toBe(
      "# Refunds\n=======\npay({ later: true })\nend\nlog()\n",
    );
    expect(isMarked(merged)).toBe(true);
    expect(isMarked(joined(merged, "both"))).toBe(false);
  });

  it("knows the marks of a file with Windows line breaks", () => {
    const windows = merged.replaceAll("\n", "\r\n");
    expect(joined(windows, "main")).toBe(
      joined(merged, "main").replaceAll("\n", "\r\n"),
    );
  });
});

describe("one version", () => {
  it("marks what the other does not have, and folds what is far from it", () => {
    const own = [...Array(20).keys()].map((n) => `line ${n}`);
    const other = own.with(10, "another");
    const lines = sideOf(`${own.join("\n")}\n`, `${other.join("\n")}\n`);
    expect(lines.map((one) => one.kind)).toEqual([
      "fold",
      "same",
      "same",
      "same",
      "added",
      "same",
      "same",
      "same",
      "fold",
    ]);
    expect(lines[4]).toEqual({ kind: "added", text: "line 10", after: 11 });
    // Without a difference nothing is hidden.
    expect(sideOf("a\nb\n", "b\na\n").map((one) => one.kind)).toEqual([
      "same",
      "same",
    ]);
  });
});

it("leads to one file", () => {
  expect(conflictPage("GA-1")).toBe("/tickets/GA-1?tab=changes&conflict=1");
  expect(conflictPage("GA-1", "a b&c.ts")).toBe(
    "/tickets/GA-1?tab=changes&conflict=a+b%26c.ts",
  );
});
