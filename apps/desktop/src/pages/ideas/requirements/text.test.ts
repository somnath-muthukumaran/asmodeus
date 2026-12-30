import { describe, expect, it } from "vitest";
import {
  moved,
  newRow,
  plainLine,
  rowsOf,
  sectionsOf,
  withRows,
} from "./text.ts";

const texts = [
  "# Refunds",
  "In front.",
  "## Problem",
  "Support can only refund a whole payment.",
  "## What it must do",
  "The page stays as it is.",
  "1. **Refund a part.** Shown at once.",
  "2. Give a reason\n   from a list.",
  "4. Show where it is.",
  "## Open questions",
];
const parts = texts.map((text, at) => ({ id: `p${at}`, text }));
const content = `${texts.slice(0, 7).join("\n\n")}\n${texts.slice(7, 9).join("\n")}\n\n${texts[9]}\n`;
const sections = sectionsOf(parts);
const must = sections[2] as (typeof sections)[number];

describe("the sections of a text", () => {
  it("are its headings, without the title", () => {
    expect(sections.map((one) => [one.id, one.name, one.body.length])).toEqual([
      ["", "", 1],
      ["p2", "Problem", 1],
      ["p4", "What it must do", 4],
      ["p9", "Open questions", 0],
    ]);
  });

  it("are found when a person uses only first headings", () => {
    const own = ["# One", "a", "# Two", "## Below", "b"];
    expect(
      sectionsOf(own.map((text, at) => ({ id: `${at}`, text }))).map((one) => [
        one.name,
        one.body.length,
      ]),
    ).toEqual([
      ["One", 1],
      ["Two", 2],
    ]);
    expect(sectionsOf([])).toEqual([]);
  });

  it("have rows without their marks", () => {
    expect(rowsOf(must)).toEqual([
      { id: "p5", kind: "text", text: "The page stays as it is." },
      {
        id: "p6",
        kind: "point",
        number: 1,
        text: "**Refund a part.** Shown at once.",
      },
      {
        id: "p7",
        kind: "point",
        number: 2,
        text: "Give a reason\n   from a list.",
      },
      { id: "p8", kind: "point", number: 4, text: "Show where it is." },
    ]);
  });
});

describe("changing a section", () => {
  it("leaves the whole text as it was when nothing changed", () => {
    for (const one of sections.slice(1, 3)) {
      expect(withRows(content, parts, one, rowsOf(one))).toBe(content);
    }
  });

  it("keeps the numbers of points in another order, and never uses one again", () => {
    const rows = moved(rowsOf(must), 3, 1).filter((row) => row.number !== 1);
    const next = { ...newRow(rows, 7), text: "Send a letter" };
    expect(next.number).toBe(8);
    expect(withRows(content, parts, must, [...rows, next])).toContain(
      "The page stays as it is.\n\n4. Show where it is.\n2. Give a reason\n   from a list.\n8. Send a letter\n\n## Open questions\n",
    );
  });

  it("writes into an empty section, and keeps more lines of an item together", () => {
    const empty = sections[3] as (typeof sections)[number];
    expect(
      withRows(content, parts, empty, [
        { kind: "line", text: "Which countries?\nAnd when?" },
        { kind: "line", text: " " },
      ]),
    ).toBe(`${content.trimEnd()}\n\n- Which countries?\n  And when?\n`);
  });

  it("gives nothing when the text is another one", () => {
    expect(withRows("Other", parts, must, [])).toBeUndefined();
  });

  it("adds a row like the last one", () => {
    expect(newRow([], 3)).toEqual({ kind: "text", text: "" });
    expect(newRow([{ kind: "line", text: "a" }], 3)).toEqual({
      kind: "line",
      text: "",
    });
  });
});

it("reads a line without its marks", () => {
  expect(plainLine("3. **Keep** [names](https://a.b) in `x`\n  here")).toBe(
    "Keep names in x here",
  );
});
