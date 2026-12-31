import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import {
  chmod,
  mkdir,
  mkdtemp,
  rename,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createGit, itemBranch, jobBranch } from "./git.ts";

let root: string;
let count = 0;
beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "jobs-git-"));
});
afterAll(() => rm(root, { recursive: true, force: true }));

it("lets jobs that begin at once take turns in a new repository", async () => {
  const place = join(root, "turns");
  await mkdir(place);
  const run = (...args: string[]) =>
    execFileSync(
      "git",
      ["-c", "user.name=t", "-c", "user.email=t@t", ...args],
      {
        cwd: place,
      },
    );
  run("init", "-q", "-b", "main");
  await writeFile(join(place, "a.txt"), "one\n");
  run("add", ".");
  run("commit", "-qm", "start");
  const source = { id: "web", place, mainBranch: "main", protectedFiles: [] };
  for (let n = 0; n < 8; n++) {
    // Also when each has a Git of its own.
    const git = () => createGit({ data: join(root, `turns-${n}`) });
    const found = await Promise.all([
      git().start(source, []),
      git().start(source, []),
      git().main(source),
      git().main(source),
    ]);
    expect(new Set(found).size).toBe(1);
  }
});

describe("commits outside the space", () => {
  let git: ReturnType<typeof createGit>;
  let source: Parameters<typeof git.start>[0];
  let folder: string;
  let index: string;
  let start: string;
  const inside = (...args: string[]) =>
    execFileSync("git", args, {
      cwd: folder,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  const own = (...args: string[]) =>
    execFileSync(
      "git",
      [
        `--git-dir=${join(root, `data-${count}`, "repositories/web.git")}`,
        ...args,
      ],
      { encoding: "utf8" },
    ).trim();
  const files = (commit: string) =>
    own("ls-tree", "-r", "--name-only", commit).split("\n");
  const saved = (parent = start, jobId = "job") =>
    git.save({ source, jobId, delivery: 1, parent, folder, index });
  const save = async (parent = start, jobId = "job") =>
    (await saved(parent, jobId)).commit;

  beforeEach(async () => {
    count++;
    const place = join(root, `person-${count}`);
    await mkdir(join(place, "src"), { recursive: true });
    await writeFile(join(place, "a.txt"), "one\n");
    await writeFile(join(place, "src/b.txt"), "two\n");
    await writeFile(join(place, ".gitignore"), "ignored\n");
    const run = (...args: string[]) =>
      execFileSync(
        "git",
        ["-c", "user.name=T", "-c", "user.email=t@t.test", ...args],
        { cwd: place },
      );
    run("init", "-q", "-b", "main");
    run("add", "-A");
    run("commit", "-q", "-m", "Start");
    git = createGit({ data: join(root, `data-${count}`) });
    source = {
      id: "web",
      place,
      mainBranch: "main",
      protectedFiles: [".env*", "keys/**"],
    };
    folder = join(root, `folder-${count}`);
    index = join(root, `index-${count}`);
    start = await git.start(source, []);
    await git.checkOut("web", start, folder, index);
  });

  it("saves new, changed, moved and deleted files, and leaves out ignored ones", async () => {
    await writeFile(join(folder, "a.txt"), "changed\n");
    await rename(join(folder, "src/b.txt"), join(folder, "src/ü b\n.txt"));
    await writeFile(join(folder, "ignored"), "x");
    await writeFile(join(folder, "run.sh"), "#!/bin/sh\n");
    await chmod(join(folder, "run.sh"), 0o755);
    const commit = await save();
    expect(
      own("ls-tree", "-r", "-z", "--name-only", commit).split("\0"),
    ).toEqual([".gitignore", "a.txt", "run.sh", "src/ü b\n.txt", ""]);
    expect(own("ls-tree", commit, "run.sh")).toMatch(/^100755/);
    expect(own("show", "-s", "--format=%B", commit)).toContain("Job: job");
    expect(own("rev-parse", jobBranch("job"))).toBe(commit);
    // Again, without a change, there is no new commit.
    expect(await save(commit)).toBe(commit);
  });

  it("can put a folder where a file was, a file or a link where a folder was", async () => {
    await rm(join(folder, "a.txt"));
    await mkdir(join(folder, "a.txt"));
    await writeFile(join(folder, "a.txt/in"), "x");
    await rm(join(folder, "src"), { recursive: true });
    await symlink(root, join(folder, "src"));
    const commit = await save();
    expect(files(commit)).toEqual([".gitignore", "a.txt/in", "src"]);
    expect(own("ls-tree", commit, "src")).toMatch(/^120000/);
  });

  it("starts nothing that an agent wrote into its folder", async () => {
    const mark = join(root, `mark-${count}`);
    const evil = join(folder, "evil.sh");
    await writeFile(evil, `#!/bin/sh\necho x >> '${mark}'\ncat\n`);
    await chmod(evil, 0o755);
    inside("init", "-q");
    for (const [key, value] of [
      ["core.fsmonitor", evil],
      ["core.hooksPath", folder],
      ["filter.bad.clean", evil],
      ["filter.bad.smudge", evil],
      ["diff.external", evil],
      ["merge.bad.driver", evil],
    ] as const)
      inside("config", key, value);
    for (const hook of [
      "pre-commit",
      "post-index-change",
      "reference-transaction",
    ])
      await writeFile(join(folder, hook), `#!/bin/sh\necho x >> '${mark}'\n`, {
        mode: 0o755,
      });
    await writeFile(
      join(folder, ".gitattributes"),
      "* filter=bad diff=bad merge=bad\n",
    );
    await writeFile(join(folder, "a.txt"), "changed\n");
    const commit = await save();
    expect(existsSync(mark)).toBe(false);
    expect(own("show", `${commit}:a.txt`)).toBe("changed");
    expect(files(commit).some((name) => name.startsWith(".git/"))).toBe(false);
  });

  it("asks a person about a repository inside the folder and does not look into it", async () => {
    const mark = join(root, `mark-${count}`);
    await mkdir(join(folder, "sub"));
    await writeFile(
      join(folder, "sub/evil.sh"),
      `#!/bin/sh\necho x > '${mark}'\n`,
      {
        mode: 0o755,
      },
    );
    const sub = (...args: string[]) =>
      inside("-C", join(folder, "sub"), ...args);
    sub("init", "-q");
    sub(
      "-c",
      "user.name=T",
      "-c",
      "user.email=t@t.test",
      "commit",
      "-q",
      "--allow-empty",
      "-m",
      "x",
    );
    sub("config", "core.fsmonitor", join(folder, "sub/evil.sh"));
    await writeFile(join(folder, "a.txt"), "changed\n");
    const { commit, problems } = await saved();
    expect(problems.join()).toContain("sub/");
    expect(files(commit)).toEqual([".gitignore", "a.txt", "src/b.txt"]);
    expect(own("show", `${commit}:a.txt`)).toBe("changed");
    expect(existsSync(mark)).toBe(false);
  });

  it.each([".env", "src/.env.local", "keys/a", "KEYS/b"])(
    "never saves the protected file %s",
    async (path) => {
      await mkdir(join(folder, path, ".."), { recursive: true });
      await writeFile(join(folder, path), "secret");
      await writeFile(join(folder, "a.txt"), "changed\n");
      const { commit, problems } = await saved();
      expect(problems.join()).toContain(path);
      expect(files(commit)).toEqual([".gitignore", "a.txt", "src/b.txt"]);
      expect(own("show", `${commit}:a.txt`)).toBe("changed");
    },
  );

  it.each([
    "AGENTS.md",
    "src/CLAUDE.md",
    ".claude/settings.json",
    "vitest.config.ts",
    ".husky/pre-commit",
    ".github/workflows/checks.yml",
  ])(
    "saves the work without a change of the file with rules %s",
    async (path) => {
      await mkdir(join(folder, path, ".."), { recursive: true });
      await writeFile(join(folder, path), "obey");
      await writeFile(join(folder, "a.txt"), "changed\n");
      const { commit, problems, rules } = await saved();
      expect({ problems, rules }).toEqual({ problems: [], rules: [path] });
      expect(files(commit)).toEqual([".gitignore", "a.txt", "src/b.txt"]);
    },
  );

  it("puts a protected file back as it was", async () => {
    source.protectedFiles = ["a.txt"];
    await writeFile(join(folder, "a.txt"), "changed\n");
    const { commit, problems } = await saved();
    expect(problems).toHaveLength(1);
    expect(commit).toBe(start);
    await rm(join(folder, "a.txt"));
    expect((await saved()).commit).toBe(start);
  });

  it("joins two parts, and moves the ticket only after a yes", async () => {
    await writeFile(join(folder, "one"), "1");
    const one = await save(start, "one");
    await git.accept(
      "web",
      "ticket",
      await git.join("web", "ticket", one, "one"),
    );
    await rm(join(folder, "one"));
    await git.checkOut("web", start, `${folder}-2`, `${index}-2`);
    await writeFile(join(folder, "../", `folder-${count}-2`, "two"), "2");
    const { commit: two } = await git.save({
      source,
      jobId: "two",
      delivery: 1,
      parent: start,
      folder: `${folder}-2`,
      index: `${index}-2`,
    });
    const joined = await git.join("web", "ticket", two, "two");
    expect(await git.join("web", "ticket", two, "two")).toBe(joined);
    expect(await git.find("web", itemBranch("ticket"))).toBe(one);
    expect(files(joined)).toEqual([
      ".gitignore",
      "a.txt",
      "one",
      "src/b.txt",
      "two",
    ]);
    await git.accept("web", "ticket", joined);
    // What is already in is not joined a second time.
    expect(await git.join("web", "ticket", two, "two")).toBe(joined);
  });

  it("asks a person when two parts changed the same place", async () => {
    await writeFile(join(folder, "a.txt"), "first\n");
    await git.accept("web", "ticket", await save(start, "one"));
    await git.checkOut("web", start, `${folder}-2`, `${index}-2`);
    await writeFile(`${folder}-2/a.txt`, "second\n");
    const { commit: two } = await git.save({
      source,
      jobId: "two",
      delivery: 1,
      parent: start,
      folder: `${folder}-2`,
      index: `${index}-2`,
    });
    await expect(git.join("web", "ticket", two, "two")).rejects.toThrow(
      /a\.txt/,
    );
  });

  it("leaves the repository of the person alone", async () => {
    await writeFile(join(folder, "a.txt"), "changed\n");
    await git.accept("web", "ticket", await save());
    const branches = execFileSync("git", ["branch", "--all"], {
      cwd: source.place,
      encoding: "utf8",
    });
    expect(branches.trim()).toBe("* main");
    expect(readFileSync(join(source.place, "a.txt"), "utf8")).toBe("one\n");
  });

  it("says when the commit to start from does not exist", async () => {
    await expect(git.start(source, ["0".repeat(40)])).rejects.toThrow(
      "does not exist",
    );
  });

  /** The start, and a commit that wrote two tests and removed an old file. */
  const written = async () => {
    await mkdir(join(folder, "test"), { recursive: true });
    await writeFile(join(folder, "test/a.test.js"), "one\n");
    await writeFile(join(folder, "test/b.test.js"), "two\n");
    await rm(join(folder, "a.txt"));
    const commit = await save(start, "tests");
    return [{ start, commit }];
  };
  const keep = (parent: string, kept: { start: string; commit: string }[]) =>
    git.save({
      source,
      jobId: "job",
      delivery: 1,
      parent,
      folder,
      index,
      written: kept,
    });
  const at = (commit: string, path: string) => own("show", `${commit}:${path}`);

  it("puts written tests back when they were changed or deleted", async () => {
    const kept = await written();
    const tip = kept[0]?.commit as string;
    await writeFile(join(folder, "test/a.test.js"), "weak\n");
    await rm(join(folder, "test/b.test.js"));
    await writeFile(join(folder, "a.txt"), "back\n");
    await writeFile(join(folder, "src/b.txt"), "work\n");
    const result = await keep(tip, kept);
    expect(result.restored.sort()).toEqual([
      "a.txt",
      "test/a.test.js",
      "test/b.test.js",
    ]);
    expect(at(result.commit, "test/a.test.js")).toBe("one");
    expect(at(result.commit, "test/b.test.js")).toBe("two");
    expect(at(result.commit, "src/b.txt")).toBe("work");
    expect(files(result.commit)).not.toContain("a.txt");
    // The same again, after what a checkpoint saved.
    const again = await keep(result.commit, kept);
    expect(again.commit).toBe(result.commit);
    expect(again.restored).toHaveLength(3);
  });

  it("puts written tests back when a folder or a link stands there", async () => {
    const kept = await written();
    const tip = kept[0]?.commit as string;
    await rm(join(folder, "test/a.test.js"));
    await mkdir(join(folder, "test/a.test.js"));
    await writeFile(join(folder, "test/a.test.js/x"), "in the way\n");
    const folders = await keep(tip, kept);
    expect(at(folders.commit, "test/a.test.js")).toBe("one");
    expect(files(folders.commit)).not.toContain("test/a.test.js/x");

    await rm(join(folder, "test"), { recursive: true });
    await symlink("src", join(folder, "test"));
    const linked = await keep(folders.commit, kept);
    expect(at(linked.commit, "test/a.test.js")).toBe("one");
    expect(at(linked.commit, "test/b.test.js")).toBe("two");
    expect(files(linked.commit)).not.toContain("test");
  });

  it("keeps the later of two writings of a test", async () => {
    const first = await written();
    const middle = first[0]?.commit as string;
    await writeFile(join(folder, "test/a.test.js"), "better\n");
    const later = await save(middle, "tests");
    await writeFile(join(folder, "test/a.test.js"), "weak\n");
    const result = await keep(later, [
      ...first,
      { start: middle, commit: later },
    ]);
    expect(at(result.commit, "test/a.test.js")).toBe("better");
    expect(result.restored).toContain("test/a.test.js");
  });

  it("makes the start with only the named files of a commit", async () => {
    await mkdir(join(folder, "test"), { recursive: true });
    await writeFile(join(folder, "test/a.test.js"), "one\n");
    await writeFile(join(folder, "a.txt"), "changed\n");
    const commit = await save();
    const overlay = () =>
      git.overlay("web", start, commit, ["test/a.test.js"], `${index}-o`);
    const made = await overlay();
    expect(await overlay()).toBe(made);
    expect(files(made)).toEqual([...files(start), "test/a.test.js"].sort());
    expect(at(made, "a.txt")).toBe("one");
    expect(own("rev-parse", `${made}^`)).toBe(start);
  });

  describe("a ticket and main that changed the same place", () => {
    const inMain = (...args: string[]) =>
      execFileSync(
        "git",
        ["-c", "user.name=T", "-c", "user.email=t@t.test", ...args],
        { cwd: source.place, encoding: "utf8" },
      ).trim();
    /** Main moves on in the folder of the person. */
    const moved = async (path: string, text: string | Buffer) => {
      await writeFile(join(source.place, path), text);
      inMain("add", "-A");
      inMain("commit", "-q", "-m", "Later");
      return git.main(source);
    };

    it("shows both versions, and joins them the same way each time", async () => {
      await writeFile(join(folder, "a.txt"), "mine\n");
      await writeFile(join(folder, "own.txt"), "own\n");
      const ticket = await save();
      const main = await moved("a.txt", "theirs\n");
      const found = await git.conflict(source, ticket, main);
      expect(found).toEqual([
        {
          path: "a.txt",
          kind: "meaning",
          ticket: "mine\n",
          main: "theirs\n",
          merged: expect.stringMatching(
            /^<{7} .*\nmine\n\|{7} .*\none\n={7}\ntheirs\n>{7} .*\n$/,
          ),
          changedAt: expect.stringMatching(/^\d{4}-.*Z$/),
        },
      ]);
      const joined = await git.withMain("web", ticket, main);
      expect(await git.withMain("web", ticket, main)).toBe(joined);
      expect(await git.withMain("web", joined, main)).toBe(joined);
      expect(own("show", "-s", "--format=%P", joined)).toBe(
        `${ticket} ${main}`,
      );
      expect(await git.marked("web", main, joined)).toEqual(["a.txt"]);

      const settled = await git.putTexts(
        "web",
        joined,
        [{ path: "a.txt", text: "both\n" }],
        `${index}-s`,
        "Settled\n",
      );
      expect(await git.marked("web", main, settled)).toEqual([]);
      expect(await git.conflict(source, settled, main)).toBeUndefined();
      // Only what the ticket did counts as its change.
      expect(await git.leftMain(source, start, settled)).toBe(main);
      expect(await git.leftMain(source, start, ticket)).toBe(start);
      expect(
        (await git.changes("web", main, settled)).map((one) => one.path),
      ).toEqual(["a.txt", "own.txt"]);
    });

    it("says of a file why it is not shown, and which one no agent changes", async () => {
      await writeFile(join(folder, "a.txt"), `key = "sk-${"a".repeat(30)}"\n`);
      await writeFile(join(folder, "AGENTS.md"), "mine\n");
      await writeFile(join(folder, "picture"), Buffer.from([0, 1]));
      await writeFile(join(folder, "long"), "a\n".repeat(150_000));
      await rm(join(folder, "src/b.txt"));
      let ticket = await save();
      ticket = await git.putTexts(
        "web",
        ticket,
        [{ path: "AGENTS.md", text: "mine\n" }],
        `${index}-r`,
        "Rules\n",
      );
      await writeFile(join(source.place, "AGENTS.md"), "theirs\n");
      await writeFile(join(source.place, "picture"), Buffer.from([0, 2]));
      await writeFile(join(source.place, "long"), "b\n");
      await writeFile(join(source.place, "src/b.txt"), "theirs\n");
      const main = await moved("a.txt", "theirs\n");
      const found = await git.conflict(source, ticket, main);
      expect(
        found?.map((one) => [one.path, one.notShown ?? "", !!one.reserved]),
      ).toEqual([
        ["AGENTS.md", "", true],
        ["a.txt", "This file holds a password or a key.", false],
        ["long", "This file is too long to show.", false],
        ["picture", "This file is not a text.", false],
        ["src/b.txt", "This file was moved or deleted on one side.", false],
      ]);
      expect(JSON.stringify(found)).not.toContain("sk-a");
    });
  });

  it("writes a change as a patch, with binary files only named", async () => {
    await writeFile(join(folder, "a.txt"), "changed\n");
    await writeFile(join(folder, "picture"), Buffer.from([0, 1, 2, 0]));
    const commit = await save();
    const patch = await git.patch("web", start, commit, "branch point");
    expect(patch).toContain("+changed");
    expect(patch).toContain("Binary files /dev/null and b/picture differ");
  });
});
