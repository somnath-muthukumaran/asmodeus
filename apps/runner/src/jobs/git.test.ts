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
});
