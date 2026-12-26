// Saves the work of agents as commits, outside the closed space. An agent may
// have written anything into its folder, also settings that make Git start a
// program. So Git works here with a repository of the runner that no agent
// reaches, without the settings of the person, and never looks into a repository
// inside the folder.
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { lstat, mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { protects } from "../sandbox/protected.ts";

/** Something in the folder that a person has to look at first. */
export class NeedsPerson extends Error {}

export interface Source {
  id: string;
  /** Folder or address that the repository is fetched from. */
  place: string;
  mainBranch: string;
  protectedFiles: string[];
}

interface Extra {
  index?: string;
  folder?: string;
  input?: string;
  env?: Record<string, string>;
}

const settings = [
  "core.hooksPath=/dev/null",
  "core.fsmonitor=false",
  "gc.auto=0",
  "maintenance.auto=false",
].flatMap((one) => ["-c", one]);

const person = {
  GIT_AUTHOR_NAME: "Asmodeus",
  GIT_AUTHOR_EMAIL: "asmodeus@localhost",
  GIT_COMMITTER_NAME: "Asmodeus",
  GIT_COMMITTER_EMAIL: "asmodeus@localhost",
};

// Names of files can hold any bytes. This way they stay as they are.
const readable = (name: string) => Buffer.from(name, "latin1").toString("utf8");
const list = (output: string) => output.split("\0").filter(Boolean);
const lines = (names: string[]) => names.map((name) => `${name}\0`).join("");

export const jobBranch = (jobId: string) => `refs/heads/job/${jobId}`;
export const itemBranch = (itemId: string) => `refs/heads/work/${itemId}`;

export function createGit(options: { data: string; path?: string }) {
  const at = (id: string) => {
    if (!/^[\w-]+$/.test(id)) throw new Error("This is not a repository.");
    return join(options.data, "repositories", `${id}.git`);
  };

  const run = (id: string, args: string[], extra: Extra = {}) =>
    new Promise<{ code: number; output: string }>((done, failed) => {
      const child = execFile(
        "git",
        [...settings, ...args],
        {
          encoding: "latin1",
          maxBuffer: 1 << 30,
          cwd: dirname(at(id)),
          env: {
            PATH: options.path ?? process.env.PATH ?? "/usr/bin:/bin",
            LC_ALL: "C",
            GIT_DIR: at(id),
            GIT_CONFIG_NOSYSTEM: "1",
            GIT_CONFIG_GLOBAL: "/dev/null",
            GIT_ATTR_NOSYSTEM: "1",
            GIT_TERMINAL_PROMPT: "0",
            GIT_NO_LAZY_FETCH: "1",
            ...(extra.index ? { GIT_INDEX_FILE: extra.index } : {}),
            ...(extra.folder ? { GIT_WORK_TREE: extra.folder } : {}),
            ...person,
            ...extra.env,
          },
        },
        (error, output, problem) => {
          const code = error ? error.code : 0;
          if (typeof code === "number" && code <= 1)
            done({ code, output: output as string });
          else
            failed(
              new Error(`Git could not do “${args[0]}”: ${problem || error}`),
            );
        },
      );
      child.stdin?.on("error", () => {});
      child.stdin?.end(extra.input ?? "", "latin1");
    });
  const git = async (id: string, args: string[], extra?: Extra) => {
    const { code, output } = await run(id, args, extra);
    if (code !== 0) throw new Error(`Git could not do “${args[0]}”.`);
    return output.trimEnd();
  };

  const find = async (id: string, name: string) => {
    const { code, output } = await run(id, [
      "rev-parse",
      "--verify",
      "--quiet",
      "--end-of-options",
      `${name}^{commit}`,
    ]).catch(() => ({ code: 1, output: "" }));
    return code === 0 ? output.trim() : undefined;
  };
  const isIn = async (id: string, commit: string, later: string) =>
    (await run(id, ["merge-base", "--is-ancestor", commit, later])).code === 0;

  return {
    find,

    /** The commit a job starts from. Fetches it when it is not here yet. */
    async start(source: Source, names: (string | undefined)[]) {
      const { id } = source;
      if (!existsSync(join(at(id), "HEAD"))) {
        await mkdir(dirname(at(id)), { recursive: true, mode: 0o700 });
        await git(id, ["init", "--quiet", "--bare", "--template="]);
      }
      const look = async () => {
        for (const name of names) {
          const commit = name && (await find(id, name));
          if (commit) return commit;
        }
        return undefined;
      };
      const wanted = names.some(Boolean);
      const known = await look();
      if (known) return known;
      await git(id, [
        "fetch",
        "--quiet",
        "--no-tags",
        "--no-write-fetch-head",
        "--no-recurse-submodules",
        "--",
        source.place,
        "+refs/heads/*:refs/from/*",
      ]);
      const found =
        (await look()) ??
        (wanted ? undefined : await find(id, `refs/from/${source.mainBranch}`));
      if (!found) throw new Error("The commit to start from does not exist.");
      return found;
    },

    /** The paths of the files of a commit. */
    async paths(id: string, commit: string) {
      return list(
        await git(id, ["ls-tree", "-r", "-z", "--name-only", commit]),
      ).map(readable);
    },

    /** The text of a file of a commit, if it is there and not too long. */
    async read(id: string, commit: string, path: string) {
      const name = `${commit}:${path}`;
      const size = await run(id, ["cat-file", "-s", name]).catch(
        () => undefined,
      );
      if (size?.code !== 0 || Number(size.output) > 5_000_000) return undefined;
      return readable((await run(id, ["cat-file", "blob", name])).output);
    },

    /** Writes the files of a commit into a new folder. */
    async checkOut(id: string, commit: string, folder: string, index: string) {
      await mkdir(folder, { recursive: true, mode: 0o700 });
      await git(id, ["read-tree", commit], { index });
      await git(id, ["checkout-index", "--all", "--index"], { index, folder });
    },

    /**
     * Saves what is in the folder as a commit on the branch of the job, and
     * returns it. Without a change it is the commit from before. What may not be
     * saved is left out, and `problems` says so for a person.
     */
    async save(options: {
      source: Source;
      jobId: string;
      delivery: number;
      parent: string;
      folder: string;
      index: string;
    }) {
      const { source, jobId, parent, folder, index } = options;
      const { id } = source;
      const place = { index, folder };
      const branch = jobBranch(jobId);

      // Only a file that is still there, below folders that are no links.
      const folders = new Map<string, boolean>([[".", true]]);
      const real = async (path: string): Promise<boolean> => {
        const known = folders.get(path);
        if (known !== undefined) return known;
        const is =
          (await real(dirname(path))) &&
          (await lstat(join(folder, readable(path))).then(
            (s) => s.isDirectory(),
            () => false,
          ));
        folders.set(path, is);
        return is;
      };
      const isFile = async (path: string) =>
        (await real(dirname(path))) &&
        (await lstat(join(folder, readable(path))).then(
          (s) => s.isFile() || s.isSymbolicLink(),
          () => false,
        ));

      const problems: string[] = [];
      const files: string[] = [];
      const gone: string[] = [];
      for (const line of list(await git(id, ["ls-files", "-z", "-s"], place))) {
        const [about, path] = line.split("\t") as [string, string];
        // A repository inside this one stays as it was.
        if (about.startsWith("160000")) continue;
        ((await isFile(path)) ? files : gone).push(path);
      }
      for (const path of list(
        await git(
          id,
          ["ls-files", "-z", "--others", "--exclude-standard"],
          place,
        ),
      )) {
        if (path.endsWith("/")) {
          problems.push(
            `The agent made a repository of its own in “${readable(path)}”. It was left out.`,
          );
          continue;
        }
        files.push(path);
      }
      await git(id, ["update-index", "-z", "--force-remove", "--stdin"], {
        ...place,
        input: lines(gone),
      });
      await git(id, ["update-index", "-z", "--add", "--stdin"], {
        ...place,
        input: lines(files),
      });

      const changed = list(
        (
          await run(
            id,
            ["diff-index", "-z", "--cached", "--name-only", parent],
            place,
          )
        ).output,
      );
      const isProtected = protects(source.protectedFiles);
      const touched = changed.filter((path) => isProtected(readable(path)));
      if (touched.length > 0) {
        await git(id, ["update-index", "-z", "--force-remove", "--stdin"], {
          ...place,
          input: lines(touched),
        });
        const before = await git(id, ["ls-tree", "-r", "-z", parent]);
        await git(id, ["update-index", "-z", "--index-info"], {
          ...place,
          input: lines(
            list(before).filter((one) =>
              touched.includes(one.slice(one.indexOf("\t") + 1)),
            ),
          ),
        });
        problems.push(
          `The agent changed protected files: ${touched.map(readable).join(", ")}. This was left out.`,
        );
      }
      const tree = await git(id, ["write-tree"], place);
      if (tree === (await git(id, ["rev-parse", `${parent}^{tree}`])))
        return { commit: parent, problems };
      const commit = await git(id, ["commit-tree", tree, "-p", parent], {
        input: `Save the work of an agent\n\nJob: ${jobId}\nDelivery: ${options.delivery}\n`,
      });
      await git(id, ["update-ref", branch, commit]);
      return { commit, problems };
    },

    /**
     * The work of a job together with what the ticket already has. The branch of
     * the ticket does not move yet. Called again, it gives the same commit.
     */
    async join(id: string, itemId: string, commit: string, jobId: string) {
      const before = await find(id, itemBranch(itemId));
      if (!before || (await isIn(id, before, commit))) return commit;
      if (await isIn(id, commit, before)) return before;
      const { code, output } = await run(id, [
        "merge-tree",
        "--write-tree",
        "--no-messages",
        "--name-only",
        "-z",
        before,
        commit,
      ]);
      const [tree, ...names] = list(output) as [string, ...string[]];
      if (code !== 0)
        throw new NeedsPerson(
          `Two parts of this ticket changed the same place: ${names.map(readable).join(", ")}.`,
        );
      const date = await git(id, ["show", "-s", "--format=%cI", commit]);
      const joined = await git(
        id,
        ["commit-tree", tree, "-p", before, "-p", commit],
        {
          input: `Join the parts of a ticket\n\nJob: ${jobId}\n`,
          env: { GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date },
        },
      );
      return joined;
    },

    /** Moves the branch of the ticket, after the server has taken the work. */
    accept: (id: string, itemId: string, commit: string) =>
      git(id, ["update-ref", itemBranch(itemId), commit]),
  };
}

export type Git = ReturnType<typeof createGit>;
