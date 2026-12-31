import { expect, it } from "vitest";
import { toCompare, toSections, toText } from "./sections.ts";

it("keeps a text without known headings as it is", () => {
  const text = "You build.\n\n- One\n- Two\n\n## Other\n\nMore";
  expect(toSections(text)).toEqual({ Role: text });
  expect(toText(toSections(text))).toBe(text);
});

it("splits a text at the known headings, and puts it together again", () => {
  const text =
    "## Role\n\nYou build.\n\n## Rules: never\n\n- Guess.\n\n## Done when\n\nIt works.";
  const found = toSections(text);
  expect(found).toEqual({
    Role: "You build.",
    "Rules: never": "- Guess.",
    "Done when": "It works.",
  });
  expect(toText(found)).toBe(text);
  expect(toText({ ...found, "Done when": " " })).not.toContain("Done when");
});

it("loses no words: a heading that comes twice, and one inside code", () => {
  const found = toSections(
    "Hello\n## role\nYou build.\n## How it works\n```\n## Role\n```\n## Role\nAgain.",
  );
  expect(found).toEqual({
    Role: "Hello\n\nYou build.\n\nAgain.",
    "How it works": "```\n## Role\n```",
  });
});

it("shows only what differs between two texts", () => {
  const old = "You build.\n\n- Look first.\n- Test it.\n- Say it.";
  const { before, after } = toCompare(
    old,
    "You build.\n\n- Look first.\n- Test it twice.\n- Ask.\n- Say it.",
  );
  const was = new Map(before.map((one) => [one.id, one.text]));
  expect(after.filter((one) => was.get(one.id) !== one.text)).toEqual([
    { id: expect.any(String), text: "- Test it twice." },
    { id: expect.any(String), text: "- Ask." },
  ]);
  expect(was.get(after[2]?.id ?? "")).toBe("- Test it.");
  expect(toCompare(old, old).before).toEqual(toCompare(old, old).after);
});
