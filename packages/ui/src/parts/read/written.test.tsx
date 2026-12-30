import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Written } from "./Written.tsx";

afterEach(cleanup);

const show = (text: string, inline = false) =>
  render(<Written text={text} inline={inline} />).container;

const document = `---
title: Beets
tags: [a, b]
---
# Pickled beets

## Method

Boil until **soft**, then _slice_ them with \`salt\` and ~~sugar~~.

- [x] Jars scalded
- [ ] Labels written

1. Wash
2. Boil

| Step | Minutes |
|---|---|
| Boil | 40 |

\`\`\`sh
salt --twice
\`\`\`
`;

describe("written text", () => {
  it("is formatted, with no marks and no second first heading", () => {
    const box = show(document);
    expect(box.querySelector("h1")).toBeNull();
    screen.getByRole("heading", { level: 2, name: "Pickled beets" });
    screen.getByRole("heading", { level: 3, name: "Method" });
    screen.getByRole("table");
    expect(screen.getAllByRole("list")).toHaveLength(2);
    expect(screen.getByRole("checkbox", { name: "Done" })).toHaveProperty(
      "checked",
      true,
    );
    screen.getByRole("checkbox", { name: "Not done" });
    expect(box.querySelector("strong")?.textContent).toBe("soft");
    expect(box.querySelector("em")?.textContent).toBe("slice");
    expect(box.querySelector("del")?.textContent).toBe("sugar");
    expect(box.querySelector("pre")?.textContent).toContain("salt --twice");
    expect(box.textContent).not.toMatch(/#|\*\*|`|\|---|title:|\[x\]/);
  });

  it("keeps a line that only draws a rule", () => {
    const box = show("---\n\nBelow the rule.\n\n---\n\nEnd.");
    expect(box.textContent).toContain("Below the rule.");
    expect(box.querySelectorAll("hr")).toHaveLength(2);
  });

  it("makes no element of HTML and shows no tag of it", () => {
    const box = show(
      [
        "<script>alert(1)</script>",
        '<img src="x" onerror="alert(1)">',
        '<iframe src="https://example.com"></iframe>',
        '<svg onload="alert(1)"><circle /></svg>',
        "<!-- hidden note -->",
        'Plain <b onclick="alert(1)">words</b> stay.',
      ].join("\n\n"),
    );
    expect(
      box.querySelectorAll("script, img, iframe, svg, b, [onclick]"),
    ).toHaveLength(0);
    expect(box.textContent).toContain("Plain words stay.");
    expect(box.textContent).not.toMatch(/<|hidden note|onerror/);
  });

  it.each([false, true])(
    "shows what only looks like HTML as typed, inline %s",
    (inline) => {
      for (const text of [
        "Returns List<string> or Map<K, V> here",
        "Run get <name> and <id>",
        "Holds when a < b and c > d",
        "if (i<n && a<b && c>d) stop",
        "Record<a, b> and Array<T>",
        "<name> is needed",
        "<T>",
        "An <!-- unclosed remark",
      ]) {
        expect(show(text, inline).textContent).toBe(text);
        cleanup();
      }
    },
  );

  it.each([false, true])(
    "leaves real HTML out beside it, inline %s",
    (inline) => {
      for (const [text, shown] of [
        ["<b>Use</b> List<string><br>now", "Use List<string> now"],
        ['<DIV CLASS="a">Map<K, V></Div>', "Map<K, V>"],
        ["<img src=x onerror=alert(1)/>for <name>", "for <name>"],
        ["<p/>a<hr />b<!-- note -->c", "abc"],
        ["<name> <script>alert(1)</script>stays", "<name> stays"],
        ["<style>\np { color: red }\n</style>\nList<string>", "List<string>"],
        ["<iframe src=x>inside</iframe><object>in</object>out", "out"],
        ["<template><name></template><T> left", "<T> left"],
        ['Tail <img src="x" onerror="alert(1)"', "Tail"],
        ["Tail <script", "Tail"],
        ["Then a <style> tag is named", "Then a  tag is named"],
        ["`<b>` and List<string>", "<b> and List<string>"],
      ] as const) {
        const box = show(text, inline);
        expect(box.textContent?.trim()).toBe(shown);
        expect(
          box.querySelectorAll("script, style, iframe, img, b, name, string"),
        ).toHaveLength(0);
        cleanup();
      }
    },
  );

  it("formats a block that begins with such a sign", () => {
    const box = show("<name> is **needed**\n\n<div>\n**kept**\n</div>");
    expect(box.querySelectorAll("strong")).toHaveLength(2);
    expect(box.textContent).toContain("<name> is needed");
    expect(box.textContent).not.toMatch(/\*|div/);
  });

  it("keeps HTML that is code", () => {
    const box = show("```\n<script>a()</script>\n```\n\n    <b>x</b>");
    expect(box.textContent).toContain("<script>a()</script>");
    expect(box.textContent).toContain("<b>x</b>");
    expect(box.querySelector("script, b")).toBeNull();
  });

  it("makes no link, and shows the address only of web and mail", () => {
    const box = show(
      [
        "[Guide](https://example.com/jars)",
        "[Mail](mailto:ada@example.com)",
        "[Run](javascript:alert(1))",
        "[Data](data:text/html;base64,PHA+)",
        "[File](file:///etc/hosts)",
        "[Near](../secret)",
        "<https://example.org>",
        "<javascript:alert(2)>",
        "www.example.net",
      ].join("\n\n"),
    );
    expect(box.querySelectorAll("a, [href]")).toHaveLength(0);
    const lines = [...box.querySelectorAll("p")].map((p) => p.textContent);
    expect(lines).toEqual([
      "Guide (https://example.com/jars)",
      "Mail (ada@example.com)",
      "Run",
      "Data",
      "File",
      "Near",
      "https://example.org",
      "javascript:alert(2)",
      "www.example.net",
    ]);
  });

  it("loads no picture and says what it shows", () => {
    const box = show("![A jar](https://example.com/jar.png)");
    expect(box.querySelector("img")).toBeNull();
    expect(box.textContent).toBe("A jar");
  });

  it("keeps a very long line", () => {
    const line = "beet".repeat(5000);
    expect(show(line).textContent).toBe(line);
  });

  it("has no blocks in a short text", () => {
    const box = show(
      "## Use **coarse** `salt`\n\n- [ ] twice <i>now</i>",
      true,
    );
    expect(box.querySelector("h2, h3, p, ul, li, input, i")).toBeNull();
    expect(box.querySelector("strong")?.textContent).toBe("coarse");
    expect(box.textContent).not.toMatch(/#|\*\*|`|\[ \]|</);
  });

  it("keeps the number a short text begins with", () => {
    expect(show("1986. A good year", true).textContent).toBe(
      "1986. A good year",
    );
  });

  it("keeps the numbers of a list that skips one", () => {
    const values = (text: string) =>
      [...show(text).querySelectorAll("li")].map((one) => one.value);
    expect(values("1. Peel\n2. Boil\n4. Slice\n5. Fill")).toEqual([0, 0, 4, 0]);
    expect(values("<b>x</b>\n\n1. Peel\n3. Boil")).toEqual([0, 3]);
    // Markdown lets every item begin with 1.
    expect(values("1. Peel\n1. Boil\n1. Slice")).toEqual([0, 0, 0]);
  });
});
