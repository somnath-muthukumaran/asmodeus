import { describe, expect, it } from "vitest";
import { isMarked, kindOf, placesOf } from "./conflict.ts";

const place = (ticket: string, before: string, main: string) =>
  `top\n<<<<<<< a\n${ticket}\n||||||| b\n${before}\n=======\n${main}\n>>>>>>> c\nend\n`;

describe("a conflict has nothing to decide when", () => {
  it.each([
    [
      "both bring something in",
      "a.ts",
      place(
        'import { a } from "./a";\nimport { b } from "./b";',
        'import { a } from "./a";',
        'import { a, c } from "./a";',
      ),
      "imports",
    ],
    [
      "it is in Go",
      "a.go",
      place('\t"fmt"\n\t"os"', '\t"fmt"', '\t"fmt"\n\t"io"'),
      "imports",
    ],
    [
      "it is in Python",
      "a.py",
      place("import os\nfrom a import b", "import os", "import os, sys"),
      "imports",
    ],
    [
      "one side only broke the lines",
      "a.ts",
      place("call(\n  one,\n  two);", "call(one, two);", "call(one, three);"),
      "format",
    ],
    [
      "both formatted it in their own way",
      "a.json",
      place('{"a": 1,\n"b": 2}', '{"a":1,"b":2}', '{ "a": 1, "b": 2 }'),
      "format",
    ],
    [
      "a tool writes the file",
      "web/pnpm-lock.yaml",
      place("a", "b", "c"),
      "lockfile",
    ],
  ])("%s", (_, path, text, kind) => {
    expect(kindOf(path, text)).toBe(kind);
  });
});

describe("a person decides when", () => {
  it.each([
    ["both change what it does", "a.ts", place("a = 1;", "a = 0;", "a = 2;")],
    ["the spaces are in a text", "a.ts", place('f("a  b")', 'f("a b")', "g()")],
    [
      "one name comes from two places",
      "a.ts",
      place(
        'import { pay } from "./new";',
        'import { pay } from "./old";',
        'import { pay } from "./bank";',
      ),
    ],
    [
      "a line runs something when it is brought in",
      "a.ts",
      place('import "./a";', "", 'import "./b";'),
    ],
    [
      "spaces say what belongs together",
      "a.py",
      place("  a()", "a()", "    a()"),
    ],
    ["it is a setting", "a.yml", place("  a: 1", "a: 1", " a: 1")],
    [
      "a line break ends the statement",
      "a.js",
      place("return\na", "x", "return a"),
    ],
    ["two signs are one", "a.js", place("a - -b", "x", "a --b")],
    ["a pattern has spaces", "a.js", place("/a  b/", "/a b/", "/c/")],
    [
      "only one of two places is plain",
      "a.ts",
      `${place('import { a } from "a";', "", 'import { b } from "b";')}${place("a", "b", "c")}`,
    ],
    ["there are no marks", "a.ts", "all is fine\n"],
    ["the marks do not fit together", "a.ts", "<<<<<<< a\nx\n"],
    ["there is no text", "a.ts", undefined],
  ])("%s", (_, path, text) => {
    expect(kindOf(path, text)).toBe("meaning");
  });
});

it("reads the marks of a file, and knows when some are left", () => {
  expect(placesOf(place("a", "b", "c"))).toEqual([
    { ticket: ["a"], before: ["b"], main: ["c"] },
  ]);
  expect(isMarked(place("a", "b", "c"))).toBe(true);
  expect(isMarked("Title\n=======\n")).toBe(false);
});
