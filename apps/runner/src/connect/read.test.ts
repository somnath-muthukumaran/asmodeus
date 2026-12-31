import { readFile, rm, symlink } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { Refused } from "../jobs/server.ts";
import { addRules, createHandle } from "./index.ts";
import { checkAddress, lookAt, lookAtEach, Problem } from "./read.ts";
import { beginGit, saveChanges } from "./save.ts";
import {
  computer,
  type Files,
  picture,
  repository,
  run,
  temporary,
  write,
} from "./testing.ts";

// Each look starts Git many times, which takes long beside other tests.
vi.setConfig({ testTimeout: 60_000 });

let root: string;
beforeEach(async () => {
  root = await temporary();
});
afterEach(() => rm(root, { recursive: true, force: true }));

const data = () => join(root, "data");
const home = () => join(root, "home");
const look = (from: string) =>
  lookAt(from, { data: data(), computer, home: home() });
const project: Files = {
  "package.json": '{"scripts":{"test":"node --test"}}',
  "a.test.js": "",
};
const shop = () => join(home(), "shop");
const committed = () => run(shop(), "ls-files").split("\n");

describe("looking", () => {
  test("reads the repositories of an app again, each where it is", async () => {
    await repository(join(shop(), "web"), project);
    await repository(join(root, "far"), project);
    const app = [
      { key: "id1", name: "web", place: join(shop(), "web") },
      { key: "id2", name: "billing", place: join(root, "far") },
    ];
    const reads = { data: data(), computer, home: home() };
    const found = await lookAtEach(app, reads);
    expect(found.map(({ key, name }) => [key, name])).toEqual([
      ["id1", "web"],
      ["id2", "billing"],
    ]);
    expect(found[1]).toMatchObject({ git: "ready", mainBranch: "main" });
    await rm(join(root, "far"), { recursive: true });
    await expect(lookAtEach(app, reads)).rejects.toThrow("“billing”");
  });

  test("finds every repository in a folder", async () => {
    for (let n = 10; n < 22; n++)
      await repository(
        join(shop(), n < 16 ? "" : "services", `r${n}`),
        project,
      );
    await repository(join(shop(), "node_modules/dep"), project);
    await repository(join(shop(), ".hidden"), project);
    await repository(join(root, "outside"), project);
    await symlink(join(root, "outside"), join(shop(), "link"));
    // A second folder of a repository is none of its own.
    run(join(shop(), "r10"), "worktree", "add", "-q", "../tree");
    const found = await look("~/shop");
    expect(found).toHaveLength(12);
    expect(found.map((one) => one.key)).toContain("services/r21");
    expect(found[0]).toMatchObject({
      name: "r10",
      git: "ready",
      mainBranch: "main",
      languages: ["JavaScript"],
      hasTests: true,
      unsaved: 0,
      commit: run(join(shop(), "r10"), "rev-parse", "HEAD"),
    });
  });

  test("reads main as it was committed, and counts what is not saved", async () => {
    await repository(shop(), project);
    run(shop(), "switch", "-qc", "work");
    await write(shop(), {
      "go.mod": "module x",
      "package.json": "{}",
      "new.txt": "x",
    });
    const before = await picture(shop());
    const [found] = await look(shop());
    expect(found).toMatchObject({
      key: ".",
      name: "shop",
      mainBranch: "main",
      unsaved: 3,
      run: { test: "npm test" },
    });
    expect(await picture(shop())).toEqual(before);
  });

  test("runs no program that the folder names", async () => {
    await repository(shop(), { ...project, ".gitattributes": "* filter=x" });
    const trap = `touch '${join(root, "ran")}'; cat`;
    run(shop(), "config", "filter.x.clean", trap);
    run(shop(), "config", "filter.x.required", "true");
    run(shop(), "config", "core.fsmonitor", trap);
    await write(shop(), { "a.test.js": "changed" });
    expect((await look(shop()))[0]?.unsaved).toBe(1);
    await expect(readFile(join(root, "ran"))).rejects.toThrow();
  });

  test("a folder without Git, and a repository without a commit", async () => {
    await write(shop(), project);
    expect((await look(shop()))[0]).toMatchObject({
      git: "none",
      languages: ["JavaScript"],
    });
    run(shop(), "init", "-q");
    expect((await look(shop()))[0]).toMatchObject({ git: "empty" });
  });

  test("says what it cannot take", async () => {
    await repository(shop(), { "web/a.js": "" });
    await expect(look(join(shop(), "web"))).rejects.toThrow("part of");
    await expect(look("~/nothing")).rejects.toThrow("no folder");
    await expect(look(home())).rejects.toThrow("folder of the project");
    await expect(look("shop")).rejects.toThrow("whole folder");
  });
});

describe("addresses", () => {
  test.each([
    "file:///etc",
    "ext::sh -c id",
    "-oProxyCommand=x",
    "http://example.test/x.git",
    "ssh://-oProxyCommand=x/y",
    "git@-host:x",
    "https://user:hunter2hunter2@example.test/x.git",
  ])("refuses %s", (address) => {
    expect(() => checkAddress(address)).toThrow(Problem);
  });

  test("takes https, ssh and the short form", () => {
    for (const one of [
      "https://example.test/a/b.git",
      "ssh://git@example.test:22/a/b",
      "git@example.test:a/b.git",
    ])
      expect(() => checkAddress(one)).not.toThrow();
  });

  test("fetches one into the folder of the runner", async () => {
    await repository(join(root, "far/shop"), project);
    // The person's own settings of Git send the address to a folder here.
    await write(root, {
      gitconfig: `[url "file://${root}/far/"]\n  insteadOf = https://example.test/\n`,
    });
    vi.stubEnv("GIT_CONFIG_GLOBAL", join(root, "gitconfig"));
    try {
      const [found] = await look("https://example.test/shop");
      expect(found).toMatchObject({
        name: "shop",
        place: "https://example.test/shop",
        git: "ready",
        mainBranch: "main",
        unsaved: 0,
        run: { test: "npm test" },
      });
    } finally {
      vi.unstubAllEnvs();
    }
  });

  test("says in plain words that there is no access", async () => {
    await expect(look("https://127.0.0.1:1/x.git")).rejects.toThrow(
      "You have no access",
    );
  });
});

test("starting Git leaves keys out, for good", async () => {
  await write(shop(), {
    "a.txt": "a",
    ".env": "TOKEN=1",
    ".env.example": "TOKEN=",
    "certs/server.key": "k",
    "node_modules/x/index.js": "",
    ".gitignore": "!.env\n",
  });
  await beginGit(shop());
  expect(committed()).toEqual([".env.example", ".gitignore", "a.txt"]);
  expect(run(shop(), "branch", "--show-current")).toBe("main");
  expect((await look(shop()))[0]?.git).toBe("ready");
  await expect(beginGit(shop())).rejects.toThrow("has Git");
});

test("a Git with nothing saved gets its first commit, without keys", async () => {
  await write(shop(), { "a.txt": "a", ".env": "TOKEN=1" });
  run(shop(), "init", "--quiet", "--initial-branch=trunk");
  run(shop(), "add", "-A");
  expect((await look(shop()))[0]?.git).toBe("empty");
  await beginGit(shop());
  expect(committed()).toEqual(["a.txt"]);
  expect((await look(shop()))[0]).toMatchObject({
    git: "ready",
    mainBranch: "trunk",
  });
  await expect(beginGit("https://example.com/a.git")).rejects.toThrow(
    "Push a first commit",
  );
});

test("saving changes leaves the folder byte for byte as it was", async () => {
  await repository(shop(), { "a.txt": "a", "b.txt": "b", ".env": "T=1" });
  await write(shop(), {
    "a.txt": "changed",
    "new.txt": "new",
    "staged.txt": "s",
    ".env": "T=2",
    ".env.local": "T=3",
  });
  run(shop(), "add", "staged.txt");
  await rm(join(shop(), "b.txt"));
  const before = await picture(shop());
  const now = new Date(2026, 11, 30);
  const branch = await saveChanges(shop(), data(), now);
  expect(branch).toBe("saved-2026-12-30");
  const after = await picture(shop());
  // Only the new branch is added.
  for (const path of Object.keys(after))
    if (
      path.includes(`refs/heads/${branch}`) ||
      path.includes(`logs/refs/heads/${branch}`)
    )
      delete after[path];
  expect(after).toEqual(before);
  expect(run(shop(), "ls-tree", "--name-only", branch).split("\n")).toEqual([
    ".env",
    "a.txt",
    "new.txt",
    "staged.txt",
  ]);
  expect(run(shop(), "show", `${branch}:.env`)).toBe("T=1");
  expect(run(shop(), "show", `${branch}:a.txt`)).toBe("changed");
  expect(await saveChanges(shop(), data(), now)).toBe("saved-2026-12-30-2");
});

describe("adding rules", () => {
  const add = async () => {
    const [found] = await look(shop());
    if (!found) throw new Error("Nothing found.");
    return found;
  };

  test("is one commit on main, and the folder follows", async () => {
    await repository(shop(), project);
    await write(shop(), { "mine.txt": "x" });
    const found = await add();
    await addRules(found, data(), process.env);
    expect(await readFile(join(shop(), "AGENTS.md"), "utf8")).toBe(found.rules);
    expect(run(shop(), "rev-list", "--count", "main")).toBe("2");
    expect(run(shop(), "status", "--porcelain")).toBe("?? mine.txt");
    await expect(addRules(found, data(), process.env)).rejects.toThrow(
      "stays as it is",
    );
  });

  test.each(["AGENTS.md", "agents.md"])(
    "never writes over %s that appeared after the look",
    async (name) => {
      await repository(shop(), project);
      const found = await add();
      await write(shop(), { [name]: "Mine" });
      await expect(addRules(found, data(), process.env)).rejects.toThrow(
        Problem,
      );
      expect(await readFile(join(shop(), name), "utf8")).toBe("Mine");
      expect(run(shop(), "rev-list", "--count", "main")).toBe("1");
    },
  );

  test("works in a clone without its history", async () => {
    await repository(join(root, "origin"), project);
    await write(join(root, "origin"), { "two.txt": "2" });
    run(join(root, "origin"), "add", "-A");
    run(join(root, "origin"), "commit", "-qm", "two");
    run(root, "clone", "-q", "--depth=1", `file://${root}/origin`, shop());
    await addRules(await add(), data(), process.env);
    expect(run(shop(), "log", "--format=%s", "-1")).toBe(
      "Add rules for agents",
    );
    expect(run(shop(), "status", "--porcelain")).toBe("");
  });

  test("writes all of them when the connection is gone already", async () => {
    await repository(join(shop(), "a"), project);
    await repository(join(shop(), "b"), project);
    const repositories = await look(shop());
    const report = vi.fn(async () => {
      throw new Refused("not_found", "Gone.");
    });
    await createHandle({ data: data(), env: process.env })(
      { id: "gone", from: shop(), do: "add_rules", repositories },
      { signal: new AbortController().signal, report },
    ).catch(() => {});
    for (const name of ["a", "b"])
      expect(await readFile(join(shop(), name, "AGENTS.md"), "utf8")).toContain(
        "npm",
      );
    expect(report).toHaveBeenCalledOnce();
  });

  test("leaves one on main alone, and pushes to no address", async () => {
    await repository(shop(), project);
    const found = await add();
    await write(shop(), { "AGENTS.md": "Theirs" });
    run(shop(), "add", "-A");
    run(shop(), "commit", "-qm", "theirs");
    await expect(addRules(found, data(), process.env)).rejects.toThrow("stays");
    await expect(
      addRules(
        { ...found, place: "git@example.test:a/b" },
        data(),
        process.env,
      ),
    ).rejects.toThrow("by its address");
  });
});
