import { execFileSync } from "node:child_process";
import { mkdtemp, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { repository, write } from "../connect/testing.ts";
import { createGit } from "./git.ts";
import { notRules, proposals } from "./rules.ts";

let root: string;
let git: ReturnType<typeof createGit>;
let commit: string;
const key = `ghp_${"0123456789abcdefghij".repeat(2)}`;
const closed = [".env*", "keys/**"];

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "rules-"));
  const place = await repository(join(root, "web"), {
    "AGENTS.md": "Old.\n",
    "jest.config.js": `token = "${key}"\n`,
    ".husky/pre-commit": "old\n",
    "docs/a.md": "a",
  });
  await write(place, { "a.txt": "a" });
  await symlink("docs", join(place, ".codex"));
  await symlink("a.txt", join(place, "CLAUDE.md"));
  const run = (...args: string[]) =>
    execFileSync(
      "git",
      ["-C", place, "-c", "user.name=t", "-c", "user.email=t@t", ...args],
      { encoding: "utf8" },
    ).trim();
  run("add", "-A");
  run("commit", "-qm", "two");
  commit = run("rev-parse", "HEAD");
  git = createGit({ data: join(root, "data") });
  await git.start(
    { id: "web", place, mainBranch: "main", protectedFiles: [] },
    [commit],
  );
});
afterAll(() => rm(root, { recursive: true, force: true }));

const propose = (path: string, text = "New.\n") =>
  proposals(git, { repositoryId: "web", commit, closed }, [
    { path, text, why: "Why.", before: "made up" },
  ]);

describe("proposed rules", () => {
  it("get the text of before from the code", async () => {
    expect(await propose("AGENTS.md")).toEqual({
      kept: [
        { path: "AGENTS.md", text: "New.\n", why: "Why.", before: "Old.\n" },
      ],
      left: [],
    });
    const added = await propose(".github/workflows/a.yml");
    expect(added.kept).toEqual([
      { path: ".github/workflows/a.yml", text: "New.\n", why: "Why." },
    ]);
  });

  it.each([
    ["../AGENTS.md", "not a plain path"],
    ["/AGENTS.md", "not a plain path"],
    ["a//AGENTS.md", "not a plain path"],
    ["a\\AGENTS.md", "not a plain path"],
    ["a\nb/AGENTS.md", "not a plain path"],
    [".git/AGENTS.md", "not a plain path"],
    ["src/a.ts", "not a file with rules"],
    [".claude/.env", "protected"],
    [".husky/.env.local", "protected"],
    [".env", "not a file with rules"],
    ["CLAUDE.md", "in its place"],
    [".codex/a.md", "in its place"],
    ["agents.md", "in its place"],
    ["AGENTS.md/CLAUDE.md", "in its place"],
    ["jest.config.js", "the file holds a key"],
  ])("leave out %j", async (path, reason) => {
    const { kept, left } = await propose(path);
    expect(kept).toEqual([]);
    expect(left).toHaveLength(1);
    expect(left[0]).toContain(reason);
  });

  it.each([
    [`use ${key}`, "holds a key"],
    ["password = [covered]", "holds a key"],
    ["x".repeat(200_001), "too long"],
    ["Old.\n", "has this text already"],
  ])("leave out a wrong text", async (text, reason) => {
    const { kept, left } = await propose("AGENTS.md", text);
    expect(kept).toEqual([]);
    expect(left[0]).toContain(reason);
    expect(left[0]).not.toContain(key);
  });

  it("take each file once, and twenty at most", async () => {
    const one = (path: string) => ({ path, text: "x", why: "y" });
    const { kept, left } = await proposals(
      git,
      { repositoryId: "web", commit, closed },
      [
        one(".claude/0"),
        ...Array.from({ length: 21 }, (_, i) => one(`.claude/${i}`)),
      ],
    );
    expect(kept).toHaveLength(20);
    expect(left.map((text) => text.split("left out: ")[1])).toEqual([
      "the file was named twice.",
      "there are more than 20.",
    ]);
  });

  it("allow only plain paths of files with rules", () => {
    expect(notRules("sub/AGENTS.md", closed)).toBeUndefined();
    expect(notRules("keys/AGENTS.md", closed)).toBe("it is a protected file");
    expect(notRules("sub/.GIT/AGENTS.md", closed)).toContain("plain path");
  });
});
