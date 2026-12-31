import {
  link,
  mkdir,
  mkdtemp,
  rm,
  symlink,
  truncate,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { collect, layOut } from "./draw.ts";

let root: string;
let folder: string;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "draw-"));
  folder = join(root, "work");
  await mkdir(join(folder, "form"), { recursive: true });
});
afterEach(() => rm(root, { recursive: true, force: true }));

const rows = ["Form"];
const put = (text: string, file = "form/default.html") =>
  writeFile(join(folder, file), text);
const taken = (main = false) => collect(folder, { rows, files: [] }, main);

test.each([
  ["<h1>Hi</h1><SCRIPT src=x>", "has a script"],
  ["<img src='data:image/png;base64,AA' onerror=run()>", "runs a script"],
  ["<img src=https://example.test/a.png>", "from an address"],
  ["<img src='a.png'>", "from an address"],
  ["<style>@import 'a.css'</style>", "from an address"],
  ["<style>p{background:url(//example.test/a)}</style>", "from an address"],
  ["<link rel=stylesheet href=a.css>", "from an address"],
  ["<iframe></iframe>", "from an address"],
  ["  ", "is empty"],
  ["<p>AKIAIOSFODNN7EXAMPLE</p>", "looks like a key"],
  ["x".repeat(200_001), "is too long"],
])("does not take %s", async (text, why) => {
  await put(text);
  expect(await taken()).toEqual({
    wrong: expect.stringContaining(why),
  });
});

test.each([
  "<h1>Refund</h1><style>p { background: url(#a) }</style><svg><use href='#a'/></svg>",
  "<img src='data:image/png;base64,AA' alt=''><a href='#next'>Next</a>",
  "<p>Moderation = on, source = none</p>",
])("takes %s", async (text) => {
  await put(text);
  expect(await taken()).toEqual({
    drawn: [{ name: "Form", fileState: "main", text }],
  });
});

test("never reads through a link, and nothing that is no file", async () => {
  await writeFile(join(root, "private.html"), "<p>private</p>");
  await symlink(join(root, "private.html"), join(folder, "form/default.html"));
  await mkdir(join(folder, "form/empty.html"));
  expect(await taken()).toEqual({ drawn: [] });
  await rm(join(folder, "form"), { recursive: true });
  await mkdir(join(root, "other"));
  await link(join(root, "private.html"), join(root, "other/default.html"));
  await symlink(join(root, "other"), join(folder, "form"));
  expect(await taken()).toEqual({ drawn: [] });
});

test("a huge file is not read", async () => {
  await put("");
  await truncate(join(folder, "form/default.html"), 1e10);
  expect(await taken()).toEqual({ wrong: "form/default.html is too long." });
});

test("the main state of every screen is asked for, and what stays is left out", async () => {
  expect(await taken(true)).toEqual({ wrong: "form/default.html is missing." });
  const files = [
    { name: "Form", fileState: "main" as const, text: "<p>1</p>" },
  ];
  expect(await layOut(folder, files)).toEqual(["form/default.html"]);
  expect(await collect(folder, { rows, files }, true)).toEqual({ drawn: [] });
});
