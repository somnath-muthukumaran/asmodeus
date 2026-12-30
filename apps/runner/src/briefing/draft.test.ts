import { describe, expect, it } from "vitest";
import { draftOf, joined, sectionsOf } from "./draft.ts";

const document = `Start\n\n## Goal\n\nSay "hi" \\ bye\n\n## What it must do\n\n1. One\n2. Two\n\n## Out of scope\n\nNothing\n`;
const answer = `I write it now.\n\n\`\`\`json\n${JSON.stringify({ content: document, points: [] }, null, 2)}\n\`\`\`\n`;
/** The answer up to the first place of these words. */
const until = (words: string) =>
  answer.slice(0, answer.indexOf(words) + words.length);

describe("a document while it is written", () => {
  it("shows nothing before it begins", () => {
    expect(draftOf("I look at the brief.")).toBeUndefined();
    expect(draftOf(until("json"))).toBeUndefined();
  });

  it("gives the finished sections and names the one it is on", () => {
    expect(draftOf(until("1. One"))).toEqual({
      text: 'Start\n\n## Goal\n\nSay "hi" \\ bye',
      section: "What it must do",
    });
  });

  it("does not take half a heading for a section", () => {
    expect(draftOf(until("## Out"))).toMatchObject({
      section: "What it must do",
    });
  });

  it("holds at every single sign, and never shows less than before", () => {
    let before = 0;
    for (let end = 0; end <= answer.length; end++) {
      const length = draftOf(answer.slice(0, end))?.text.length ?? 0;
      expect(length).toBeGreaterThanOrEqual(before);
      before = length;
    }
    expect(draftOf(answer)).toEqual({ text: document });
  });

  it("covers a key in a finished section", () => {
    const key = `ghp_${"a1B2".repeat(9)}`;
    const said = `\`\`\`json\n{"content": "## A\\n${key}\\n## B\\nx`;
    const draft = draftOf(said);
    expect(draft?.section).toBe("B");
    expect(draft?.text).not.toContain(key);
  });

  it("puts what was written before a stop in front", () => {
    const said = `\`\`\`json\n{"content": "## C\\nthree\\n## D\\nfo`;
    expect(draftOf(said, "## A\none\n\n## B\ntwo")).toEqual({
      text: "## A\none\n\n## B\ntwo\n\n## C\nthree",
      section: "D",
    });
  });

  it("does not show one that is far too long", () => {
    const long = "a ".repeat(110_000);
    expect(
      draftOf(`\`\`\`json\n{"content": "## A\\n${long}\\n## B\\nx`),
    ).toBeUndefined();
  });
});

describe("joining", () => {
  it("replaces a section that was written once more", () => {
    expect(joined("## A\none\n\n## B\ntwo", "## b\nnew\n\n## C\nthree")).toBe(
      "## A\none\n\n## b\nnew\n\n## C\nthree",
    );
  });

  it("leaves a document alone that nobody stopped", () => {
    expect(joined(undefined, "x\n")).toBe("x\n");
  });

  it("sees no heading in a block of code", () => {
    expect(sectionsOf("## A\n```\n## not one\n```\n## B\nx")).toHaveLength(2);
  });
});
