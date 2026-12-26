// Moves main in the folder of a person. Work that is not in Git is never touched:
// nothing changed, new or in the index is written over. Git runs there with the
// settings of the person, so that their filters work, but with no hooks.
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { lstat, readFile, readlink } from "node:fs/promises";
import { join, resolve } from "node:path";

/** Something in the folder that a person has to look at first. */
export class NeedsPerson extends Error {}

const settings = [
  "core.hooksPath=/dev/null",
  "core.fsmonitor=false",
  "gc.auto=0",
  "maintenance.auto=false",
  "submodule.recurse=false",
].flatMap((one) => ["-c", one]);

// Names of files can hold any bytes. This way they stay as they are.
const readable = (name: string) => Buffer.from(name, "latin1").toString("utf8");
const list = (output: string) => output.split("\0").filter(Boolean);
const none = "000000";

/** Git in a folder of the person. What it says is never shown to anyone. */
function gitIn(path: string | undefined) {
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    ...(path ? { PATH: path } : {}),
    LC_ALL: "C",
    GIT_TERMINAL_PROMPT: "0",
  };
  for (const name of ["GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE"])
    delete env[name];
  return (cwd: string, args: string[], input = "") =>
    new Promise<{ code: number; output: string }>((done) => {
      const child = execFile(
        "git",
        [...settings, ...args],
        { cwd, env, encoding: "latin1", maxBuffer: 1 << 30 },
        (error, output) => {
          const code = error ? error.code : 0;
          done({
            code: typeof code === "number" ? code : 128,
            output: output as string,
          });
        },
      );
      child.stdin?.on("error", () => {});
      child.stdin?.end(input, "latin1");
    });
}

type Git = ReturnType<typeof gitIn>;

export async function moveInFolder(options: {
  place: string;
  branch: string;
  /** Where the new commit is fetched from. */
  from: { repository: string; ref: string };
  /** A ref of ours in the place, only for as long as it is needed. */
  through: string;
  old: string;
  planned: string;
  path?: string;
  /** Called when main has moved and the files have not. */
  moved?: () => void;
}): Promise<"moved" | "changed"> {
  const { place, old, planned, through } = options;
  const git = gitIn(options.path);
  const branch = `refs/heads/${options.branch}`;
  const tip = async () =>
    (
      await git(place, ["rev-parse", "--verify", "--quiet", branch])
    ).output.trim();

  let now = await tip();
  const there =
    now === planned ||
    (await git(place, ["merge-base", "--is-ancestor", planned, now])).code ===
      0;
  if (!there && now !== old) return "changed";
  const folders = await checkedOut(git, place, branch);

  if (!there) {
    const fetched = await git(place, [
      "fetch",
      "--quiet",
      "--no-tags",
      "--no-write-fetch-head",
      "--no-recurse-submodules",
      "--",
      options.from.repository,
      `+${options.from.ref}:${through}`,
    ]);
    if (fetched.code !== 0)
      throw new NeedsPerson(
        `Git could not write into “${place}”. Look if the folder may be written.`,
      );
    try {
      for (const folder of folders)
        await follow(git, folder, old, planned, false);
      const set = await git(place, ["update-ref", branch, planned, old]);
      if (set.code !== 0) {
        if ((await tip()) !== old) return "changed";
        throw new NeedsPerson(
          `Git could not move ${options.branch} in “${place}”. If no Git program is running there, remove the lock file of that branch and try again.`,
        );
      }
    } finally {
      await git(place, ["update-ref", "-d", through]);
    }
    now = planned;
  }
  options.moved?.();
  for (const folder of folders) await follow(git, folder, old, now, true);
  return "moved";
}

/** The folders that have main checked out. None of them may be in the middle of something. */
async function checkedOut(git: Git, place: string, branch: string) {
  const { code, output } = await git(place, [
    "worktree",
    "list",
    "--porcelain",
    "-z",
  ]);
  if (code !== 0) throw new Error(`“${place}” is not a Git repository.`);
  const folders: string[] = [];
  for (const record of output.split("\0\0")) {
    const lines = record.split("\0");
    const folder = readable(
      lines.find((l) => l.startsWith("worktree "))?.slice(9) ?? "",
    );
    if (!folder || lines.includes("bare") || !existsSync(folder)) continue;
    const has = lines.includes(`branch ${branch}`);
    const dir = readable(
      (await git(folder, ["rev-parse", "--absolute-git-dir"])).output.trim(),
    );
    const read = (name: string) =>
      readFile(join(dir, name), "utf8").then(
        (text) => text.trim(),
        () => "",
      );
    // A rebase or a search of main would move it when it ends.
    const onMain =
      (await read("rebase-merge/head-name")) === branch ||
      (await read("rebase-apply/head-name")) === branch ||
      `refs/heads/${await read("BISECT_START")}` === branch;
    const busy = [
      "MERGE_HEAD",
      "CHERRY_PICK_HEAD",
      "REVERT_HEAD",
      "rebase-merge",
      "rebase-apply",
      "BISECT_LOG",
    ].some((name) => existsSync(join(dir, name)));
    if (onMain || (has && busy))
      throw new NeedsPerson(
        `In “${folder}” a merge, rebase or similar is going on. Finish or stop it, then try again.`,
      );
    if (has) folders.push(folder);
  }
  return folders;
}

/**
 * Brings the files and the index of a folder from one commit to another. Before
 * main moves it only looks. Afterwards it also finishes what was cut off: a file
 * that has the new content counts as done, and one that is missing is written.
 */
async function follow(
  git: Git,
  folder: string,
  from: string,
  to: string,
  write: boolean,
) {
  const run = async (args: string[], input?: string) => {
    const { code, output } = await git(folder, args, input);
    if (code !== 0) throw new NeedsPerson(`Git could not read “${folder}”.`);
    return output;
  };
  const indexAgainst = async (commit: string) =>
    new Set(
      list(
        await run([
          "diff-index",
          "--cached",
          "-z",
          "--name-only",
          "--no-renames",
          commit,
        ]),
      ),
    );
  const raw = list(
    await run(["diff-tree", "-r", "-z", "--no-renames", from, to]),
  );
  const changes = raw.flatMap((about, i) => {
    if (i % 2) return [];
    const [before, mode, , oid] = about.slice(1).split(" ") as string[];
    return [
      {
        path: raw[i + 1] as string,
        before: before as string,
        mode: mode as string,
        oid: oid as string,
      },
    ];
  });
  const notNew = await indexAgainst(to);
  // Where the index has the new content, Git leaves the file as it is.
  const stale = changes.filter((c) => notNew.has(c.path));
  if (stale.length === 0) return;

  const lock = resolve(
    folder,
    readable((await run(["rev-parse", "--git-path", "index.lock"])).trim()),
  );
  if (existsSync(lock))
    throw new NeedsPerson(
      `Another Git program works in “${folder}”, or one was stopped. If none is running there, remove “${lock}” and try again.`,
    );
  // So that a file that was only touched does not count as changed.
  await git(folder, ["update-index", "-q", "--refresh"]);
  const notOld = await indexAgainst(from);
  const listed = list(await run(["diff-files", "-z", "--name-status"]));
  const dirty = new Map<string, string>();
  for (let i = 0; i < listed.length; i += 2)
    dirty.set(listed[i + 1] as string, listed[i] as string);

  const deleted = new Set(
    changes.filter((c) => c.mode === none).map((c) => c.path),
  );
  const lower = new Set([...deleted].map((path) => path.toLowerCase()));
  const onDisk = (path: string) =>
    lstat(join(folder, readable(path))).catch(() => undefined);

  /** Whether the file is what the new commit has. */
  const isNew = async ({ path, mode, oid }: (typeof changes)[number]) => {
    const found = await onDisk(path);
    if (mode === none) return !found;
    if (!found || found.isDirectory()) return false;
    if (found.isSymbolicLink() !== (mode === "120000")) return false;
    const name = readable(path);
    const hash = found.isSymbolicLink()
      ? await run(
          ["hash-object", "--stdin"],
          await readlink(join(folder, name), "latin1"),
        )
      : await run(["hash-object", `--path=${name}`, "--", name]);
    return hash.trim() === oid;
  };

  /** Whether writing a new file here would take away something of the person. */
  const inTheWay = async (path: string) => {
    const parts = path.split("/");
    for (let i = 1; i < parts.length; i++) {
      const parent = parts.slice(0, i).join("/");
      const found = await onDisk(parent);
      if (found && !found.isDirectory() && !deleted.has(parent)) return true;
    }
    const found = await onDisk(path);
    // Only the case of the name changes.
    if (!found || lower.has(path.toLowerCase())) return false;
    if (!found.isDirectory()) return true;
    // Also the files that Git ignores are work of the person.
    const others = ["ls-files", "-z", "--others", "--", readable(path)];
    return (await run(others)).length > 0;
  };

  const done: string[] = [];
  const unsaved: string[] = [];
  for (const change of stale) {
    const { path, before, mode, oid } = change;
    const state = dirty.get(path);
    if (notOld.has(path)) unsaved.push(path);
    else if (before !== none && !state) continue;
    else if (before === none && !(await inTheWay(path))) continue;
    else if (write && (await isNew(change)))
      done.push(`${mode} ${oid}\t${path}\0`);
    // Missing, so writing it takes nothing away.
    else if (!(write && before !== none && state === "D")) unsaved.push(path);
  }
  const refused = (what: string) =>
    new NeedsPerson(
      write
        ? `Main has the ticket now, but the files in “${folder}” could not all be brought up to date, because they were changed there${what}. Save or remove these changes, then try again.`
        : `“${folder}” has changes that are not saved in Git, and the ticket changes the same files${what}. Save or remove them, then try again.`,
    );
  if (unsaved.length)
    throw refused(`: ${unsaved.slice(0, 10).map(readable).join(", ")}`);
  if (done.length)
    await run(["update-index", "-z", "--index-info"], done.join(""));
  const moved = await git(folder, [
    "read-tree",
    "-m",
    "-u",
    ...(write ? [] : ["-n"]),
    from,
    to,
  ]);
  if (moved.code !== 0) throw refused("");
  if (done.length) await git(folder, ["update-index", "-q", "--refresh"]);
}
