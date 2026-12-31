// Saves the work of agents as commits, outside the closed space. An agent may
// have written anything into its folder, also settings that make Git start a
// program. So Git works here with a repository of the runner that no agent
// reaches, without the settings of the person, and never looks into a repository
// inside the folder.
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { lstat, mkdir, rm, stat } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { ConflictFile, SearchFor } from "@asmodeus/contracts";
import { protects, ruleFiles } from "../sandbox/protected.ts";
import { cover, coverLines, holdsSecret } from "../sandbox/secrets.ts";
import { isMarked, kindOf } from "./conflict.ts";
import { moveInFolder, NeedsPerson } from "./main.ts";
import type { ChangedFile, FilePatch } from "./server.ts";

export { NeedsPerson };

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
  env?: NodeJS.ProcessEnv;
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

/** A place that is not a folder of this computer, but an address. */
export const isAddress = (place: string) =>
  /^(https:\/\/|ssh:\/\/|[\w.-]+@[\w.-]+:)/.test(place);

/**
 * An address is read and written with the person's own sign-in, and never asks.
 * The repository of the runner is out of reach of every agent, so their Git
 * settings can be used for it.
 */
export const signIn = (): NodeJS.ProcessEnv => ({
  HOME: process.env.HOME,
  XDG_CONFIG_HOME: process.env.XDG_CONFIG_HOME,
  SSH_AUTH_SOCK: process.env.SSH_AUTH_SOCK,
  GIT_CONFIG_GLOBAL: process.env.GIT_CONFIG_GLOBAL,
  GIT_CONFIG_NOSYSTEM: undefined,
  GIT_SSH_COMMAND: "ssh -o BatchMode=yes",
  GIT_TERMINAL_PROMPT: "0",
  GIT_ASKPASS: "",
  SSH_ASKPASS: "",
});

// Names of files can hold any bytes. This way they stay as they are.
const readable = (name: string) => Buffer.from(name, "latin1").toString("utf8");
const list = (output: string) => output.split("\0").filter(Boolean);
const lines = (names: string[]) => names.map((name) => `${name}\0`).join("");

/** The two commits of a merge that are saved before main moves. */
const mergeRef = (jobId: string, which: "old" | "planned") => {
  if (!/^[\w-]+$/.test(jobId)) throw new Error("This is not a job.");
  return `refs/merge/${jobId}/${which}`;
};

export interface Change {
  path: string;
  how: "added" | "changed" | "deleted";
}

/** A patch that is longer than this is not shown. */
export const longestPatch = 1_000_000;
/** Both versions of a file up to this length can be shown and settled by hand. */
const longestShown = 200_000;
/** And all of them together: the server takes no longer report. */
const longestTogether = 2_000_000;
/** A file that is longer than this has no patch: it cannot be covered. */
const longestFile = 5_000_000;

const lockFiles =
  /(^|\/)(package-lock\.json|npm-shrinkwrap\.json|pnpm-lock\.yaml|yarn\.lock|bun\.lockb?|Cargo\.lock|go\.sum|poetry\.lock|uv\.lock|Pipfile\.lock|Gemfile\.lock|composer\.lock)$/;
const generatedFolders = /(^|\/)(dist|node_modules|__generated__)\//;
const generatedMark = /@generated\b|\bgenerated\b.*\bdo not edit\b/i;

/**
 * The hunks of a patch with each line taken from the covered files. The words
 * behind a hunk header are a line of the file too, so they are left out.
 */
function coveredHunks(patch: string, before: string[], after: string[]) {
  let old = 0;
  let now = 0;
  return patch
    .split("\n")
    .map((line) => {
      const head = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(line);
      if (head) {
        old = Number(head[1]) - 1;
        now = Number(head[2]) - 1;
        return head[0];
      }
      if (line.startsWith("-")) return `-${before[old++] ?? ""}`;
      if (line.startsWith("+")) return `+${after[now++] ?? ""}`;
      if (!line.startsWith(" ")) return line;
      old++;
      return ` ${after[now++] ?? ""}`;
    })
    .join("\n");
}

export const jobBranch = (jobId: string) => `refs/heads/job/${jobId}`;
/** What a person changed by hand for an item, as it was saved last. */
export const handRef = (itemId: string) => `refs/by-hand/${itemId}`;
export const itemBranch = (itemId: string) => `refs/heads/work/${itemId}`;

const turns = new Map<string, Promise<unknown>>();

/**
 * One after the other for the same repository. Two jobs that begin together
 * would else both make it, or both write the same branches, and Git refuses the
 * second one.
 */
function inTurn<T>(place: string, does: () => Promise<T>): Promise<T> {
  const mine = (turns.get(place) ?? Promise.resolve()).then(does, does);
  turns.set(place, mine);
  const over = () => {
    if (turns.get(place) === mine) turns.delete(place);
  };
  mine.then(over, over);
  return mine;
}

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

  /** Makes the repository of the runner, when it is not there yet. */
  const open = (id: string) =>
    inTurn(at(id), async () => {
      if (existsSync(join(at(id), "HEAD"))) return;
      await mkdir(dirname(at(id)), { recursive: true, mode: 0o700 });
      await git(id, ["init", "--quiet", "--bare", "--template="]);
    });
  const fetch = (source: Source, spec: string) =>
    inTurn(at(source.id), () =>
      git(
        source.id,
        [
          "fetch",
          "--quiet",
          "--no-tags",
          "--no-write-fetch-head",
          "--no-recurse-submodules",
          // Else a folder that was cloned without its history gives no branch.
          "--update-shallow",
          "--",
          source.place,
          spec,
        ],
        reaching(source),
      ),
    );
  const reaching = ({ place }: Source) =>
    isAddress(place) ? { env: signIn() } : {};
  /** The main branch as it is now where it comes from. */
  const main = async (source: Source) => {
    await open(source.id);
    const name = `refs/from/${source.mainBranch}`;
    await fetch(source, `+refs/heads/${source.mainBranch}:${name}`);
    const commit = await find(source.id, name);
    if (!commit) throw new Error("The main branch does not exist.");
    return commit;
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

  /** The paths that changed between two commits. */
  const changes = async (
    id: string,
    from: string,
    to: string,
  ): Promise<Change[]> => {
    const found = list(
      await git(id, [
        "diff-tree",
        "-r",
        "-z",
        "--no-renames",
        "--name-status",
        from,
        to,
      ]),
    );
    const how: Record<string, Change["how"]> = { A: "added", D: "deleted" };
    return found.flatMap((letter, i) =>
      i % 2
        ? []
        : [
            {
              path: readable(found[i + 1] as string),
              how: how[letter] ?? "changed",
            },
          ],
    );
  };

  /**
   * The text of these objects. One that is missing or too long is not there.
   */
  const blobs = async (id: string, hashes: string[]) => {
    const found = new Map<string, string>();
    if (hashes.length === 0) return found;
    const sizes = await git(id, ["cat-file", "--batch-check"], {
      input: `${hashes.join("\n")}\n`,
    });
    const groups: string[][] = [[]];
    let total = 0;
    for (const line of sizes.split("\n")) {
      const [hash, type, size] = line.split(" ");
      if (type !== "blob" || Number(size) > longestFile) continue;
      if (total > 50_000_000) {
        groups.push([]);
        total = 0;
      }
      total += Number(size);
      groups.at(-1)?.push(hash as string);
    }
    for (const group of groups) {
      if (group.length === 0) continue;
      const { output } = await run(id, ["cat-file", "--batch"], {
        input: `${group.join("\n")}\n`,
      });
      for (let at = 0; at < output.length; ) {
        const end = output.indexOf("\n", at);
        const [hash, , size] = output.slice(at, end).split(" ");
        const from = end + 1;
        found.set(hash as string, output.slice(from, from + Number(size)));
        at = from + Number(size) + 1;
      }
    }
    return found;
  };

  /**
   * What changed between two commits, one entry for each file, at most `most`.
   * Keys and passwords are covered, and no patch changes its number of lines.
   */
  const fileChanges = async (
    id: string,
    from: string,
    to: string,
    most: number,
    /** How many unchanged lines stand around a change. */
    context = 20,
  ): Promise<{ files: Omit<FilePatch, "own">[]; total: number }> => {
    const options = ["-r", "--no-renames", "--no-ext-diff", "--no-textconv"];
    const diff = async (...more: string[]) =>
      (await run(id, ["diff-tree", ...options, ...more, from, to, "--"]))
        .output;
    // ":mode mode hash hash letter", then the name.
    const raw = list(await diff("-z", "--raw", "--no-abbrev"));
    const counts = list(await diff("-z", "--numstat"));
    // A patch that is too long for Git to give out leaves all without lines.
    const whole = await diff("-p", `--unified=${context}`, "--no-color").catch(
      () => "",
    );
    // A file that became a link has two parts with one first line.
    const patches: { head: string; hunks: string }[] = [];
    for (const part of whole.split(/^(?=diff --git )/m)) {
      if (!part) continue;
      const head = part.slice(0, part.indexOf("\n"));
      const start = part.search(/^@@/m);
      const hunks = start < 0 ? "" : part.slice(start);
      const last = patches.at(-1);
      if (last?.head === head) last.hunks += hunks;
      else patches.push({ head, hunks });
    }

    const entries = counts.slice(0, most).map((line, i) => {
      const [added, deleted] = line.split("\t") as [string, string];
      const [, , before, after, letter] = (raw[i * 2] as string).split(" ");
      return {
        path: readable(raw[i * 2 + 1] as string),
        how: (letter === "A"
          ? "added"
          : letter === "D"
            ? "deleted"
            : "changed") as ChangedFile["how"],
        binary: added === "-",
        added: Number(added) || 0,
        deleted: Number(deleted) || 0,
        before: before as string,
        after: after as string,
        hunks: patches[i]?.hunks ?? "",
      };
    });
    const texts = await blobs(id, [
      ...new Set(
        entries
          .filter((one) => !one.binary)
          .flatMap((one) => [one.before, one.after])
          .filter((hash) => !/^0+$/.test(hash)),
      ),
    ]);
    const linesOf = (hash: string) => {
      if (/^0+$/.test(hash)) return [];
      const text = texts.get(hash);
      return text === undefined
        ? undefined
        : coverLines(readable(text)).split("\n");
    };

    const files = entries.map(({ before, after, hunks, ...one }) => {
      const old = one.binary ? undefined : linesOf(before);
      const now = one.binary ? undefined : linesOf(after);
      const first = (one.how === "deleted" ? old : now)?.slice(0, 5);
      const file: ChangedFile = {
        ...one,
        path: cover(one.path),
        generated:
          lockFiles.test(one.path) ||
          generatedFolders.test(one.path) ||
          !!first?.some((line) => generatedMark.test(line)),
      };
      // Without both files nothing can be covered for sure.
      if (!hunks || !old || !now) return { file };
      const patch = coveredHunks(readable(hunks), old, now);
      return patch.length > longestPatch ? { file } : { file, patch };
    });
    return { files, total: counts.length };
  };

  /**
   * Puts every file that writing the tests changed back into the index, as it
   * was afterwards. Returns the names of those that differed.
   */
  const keepWritten = async (
    id: string,
    written: { start: string; commit: string }[],
    place: Extra,
    mayKeep: (path: string) => boolean,
    byHand?: string,
  ) => {
    // By path: the entry of the commit, or none where the file was deleted.
    const wanted = new Map<string, string | undefined>();
    for (const { start, commit } of written) {
      const paths = new Set(
        (await changes(id, start, commit)).map((one) => one.path),
      );
      const entries = new Map(
        list(await git(id, ["ls-tree", "-r", "-z", commit])).map((one) => [
          readable(one.slice(one.indexOf("\t") + 1)),
          one,
        ]),
      );
      for (const path of paths)
        if (mayKeep(path)) wanted.set(path, entries.get(path));
    }
    if (wanted.size === 0) return [];
    // A person may change them. Then theirs count.
    if (byHand)
      for (const one of list(await git(id, ["ls-tree", "-r", "-z", byHand]))) {
        const path = readable(one.slice(one.indexOf("\t") + 1));
        if (wanted.has(path)) wanted.set(path, one);
      }
    const now = new Map(
      list(await git(id, ["ls-files", "-z", "-s"], place)).map((one) => {
        const [about, path] = one.split("\t") as [string, string];
        const [mode, hash] = about.split(" ");
        return [readable(path), { path, is: `${mode} ${hash}` }];
      }),
    );
    const differ = [...wanted].filter(([path, entry]) => {
      // "mode type hash", a tab, and the name
      const [mode, , hash] = entry?.split("\t")[0]?.split(" ") ?? [];
      return now.get(path)?.is !== (entry ? `${mode} ${hash}` : undefined);
    });
    await git(id, ["update-index", "-z", "--force-remove", "--stdin"], {
      ...place,
      input: lines(
        differ.flatMap(([path]) => {
          const there = now.get(path);
          return there ? [there.path] : [];
        }),
      ),
    });
    // Also takes away a folder or a link that stands where the file belongs.
    await git(id, ["update-index", "-z", "--index-info"], {
      ...place,
      input: lines(differ.flatMap(([, entry]) => (entry ? [entry] : []))),
    });
    return differ.map(([path]) => path);
  };

  /**
   * Puts what is in the folder into the index. Returns the folders that are a
   * repository of their own, which are left out.
   */
  const stage = async (id: string, place: Extra & { folder: string }) => {
    const { folder } = place;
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

    const own: string[] = [];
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
      // The Finder leaves one in every folder it shows.
      if (/(^|\/)\.DS_Store$/.test(path)) continue;
      if (path.endsWith("/")) {
        own.push(readable(path));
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
    return own;
  };

  /** The files of a commit with one more, as a tree. */
  const treeWith = async (
    id: string,
    commit: string,
    path: string,
    text: string,
    name: string,
  ) => {
    const index = join(dirname(at(id)), `${id}.${name}.index`);
    const clean = async () => {
      for (const left of [index, `${index}.lock`])
        await rm(left, { force: true });
    };
    // A runner that was killed in the middle leaves both.
    await clean();
    try {
      await git(id, ["read-tree", commit], { index });
      const blob = await git(id, ["hash-object", "-w", "--stdin"], {
        input: Buffer.from(text).toString("latin1"),
      });
      await git(
        id,
        ["update-index", "--add", "--cacheinfo", `100644,${blob},${path}`],
        { index },
      );
      return await git(id, ["write-tree"], { index });
    } finally {
      await clean();
    }
  };

  /** Both together as one tree, with marks at the places that do not fit. */
  const together = async (id: string, ticket: string, main: string) => {
    const { code, output } = await run(id, [
      "-c",
      "merge.conflictStyle=diff3",
      "merge-tree",
      "--write-tree",
      "--no-messages",
      "--name-only",
      "-z",
      ticket,
      main,
    ]);
    const [tree, ...names] = list(output) as [string, ...string[]];
    return { tree, names: code === 0 ? [] : [...new Set(names)] };
  };

  /** The text of a file, or why it cannot be shown. */
  const shown = async (id: string, commit: string, name: string) => {
    const at = `${commit}:${name}`;
    const size = await run(id, ["cat-file", "-s", at]).catch(() => undefined);
    if (size?.code !== 0) return { gone: true };
    if (Number(size.output) > longestShown) return { long: true };
    const text = readable((await run(id, ["cat-file", "blob", at])).output);
    return { text };
  };

  return {
    find,
    changes,
    fileChanges,

    /**
     * What does not fit between a ticket and main: each file with both versions
     * and what kind it is. Undefined when they fit.
     */
    async conflict(
      source: Source,
      ticket: string,
      main: string,
    ): Promise<ConflictFile[] | undefined> {
      const { id } = source;
      const { tree, names } = await together(id, ticket, main);
      if (!names.length) return undefined;
      const reserved = protects([...source.protectedFiles, ...ruleFiles]);
      const files: ConflictFile[] = [];
      let length = 0;
      for (const name of names.slice(0, 200)) {
        const path = readable(name);
        const mine = await shown(id, ticket, name);
        const theirs = await shown(id, main, name);
        const both = await shown(id, tree, name);
        const texts = [mine.text, theirs.text, both.text];
        const size = texts.reduce((sum, one) => sum + (one?.length ?? 0), 0);
        const long =
          texts.some((one) => one === undefined) ||
          length + size > longestTogether;
        const why =
          mine.gone || theirs.gone || both.gone
            ? "This file was moved or deleted on one side."
            : long
              ? "This file is too long to show."
              : texts.some((one) => /[\0\uFFFD]/.test(one as string))
                ? "This file is not a text."
                : texts.some((one) => holdsSecret(one as string))
                  ? "This file holds a password or a key."
                  : !isMarked(both.text as string)
                    ? "The two do not fit, but no line shows it."
                    : undefined;
        const date = await git(id, [
          "log",
          "-1",
          "--format=%cI",
          main,
          "--",
          `:(top,literal)${name}`,
        ]).catch(() => "");
        if (!why) length += size;
        files.push({
          path: cover(path),
          kind: mine.gone || theirs.gone ? "meaning" : kindOf(path, both.text),
          ...(reserved(path) ? { reserved: true } : {}),
          ...(why
            ? { notShown: why }
            : {
                ticket: mine.text as string,
                main: theirs.text as string,
                merged: both.text as string,
              }),
          ...(date ? { changedAt: new Date(date).toISOString() } : {}),
        });
      }
      return files;
    },

    /**
     * The ticket with main in it: a commit with both as parents, and conflict
     * marks where they do not fit. Called again, it gives the same commit. No
     * branch moves.
     */
    async withMain(id: string, ticket: string, main: string) {
      if (await isIn(id, main, ticket)) return ticket;
      const { tree } = await together(id, ticket, main);
      const date = await git(id, ["show", "-s", "--format=%cI", ticket]);
      return git(id, ["commit-tree", tree, "-p", ticket, "-p", main], {
        input: "Bring main into the ticket\n",
        env: { GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date },
      });
    },

    /**
     * Where a commit left main. That is the start it was given, unless main came
     * into it later: then it is that commit of main, so that what others did does
     * not count as its own.
     */
    async leftMain(
      source: Pick<Source, "id" | "mainBranch">,
      start: string,
      commit: string,
    ) {
      const { id, mainBranch } = source;
      const now = await find(id, `refs/from/${mainBranch}`);
      const point = now && (await this.base(id, now, commit).catch(() => ""));
      return point && (await isIn(id, start, point)) ? point : start;
    },

    /** The files in which a commit added conflict marks since it left main. */
    async marked(id: string, main: string, commit: string) {
      const patch = await this.patch(id, main, commit, "branch point");
      const found: string[] = [];
      for (const part of patch.split(/^(?=diff --git )/m)) {
        const name = /^\+\+\+ (?:"?b\/)(.*?)"?\t?$/m.exec(part)?.[1];
        if (name && /^\+<{7} /m.test(part) && /^\+>{7} /m.test(part))
          found.push(name);
      }
      return found;
    },

    /**
     * A commit with one more file on top of another. Called again, it gives the
     * same commit. No branch moves.
     */
    async withFile(
      id: string,
      commit: string,
      path: string,
      text: string,
      message: string,
    ) {
      const tree = await treeWith(id, commit, path, text, commit);
      const date = await git(id, ["show", "-s", "--format=%cI", commit]);
      return git(id, ["commit-tree", tree, "-p", commit], {
        input: message,
        env: { GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date },
      });
    },

    /** The last commit that both have, if they have one. */
    async base(id: string, one: string, other: string) {
      const { code, output } = await run(id, ["merge-base", one, other]);
      return code === 0 ? output.trim() : undefined;
    },

    /** The commit a job starts from. Fetches it when it is not here yet. */
    async start(source: Source, names: (string | undefined)[]) {
      const { id } = source;
      await open(id);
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
      await fetch(source, "+refs/heads/*:refs/from/*");
      const found =
        (await look()) ??
        (wanted ? undefined : await find(id, `refs/from/${source.mainBranch}`));
      if (!found) throw new Error("The commit to start from does not exist.");
      return found;
    },

    /** The files of a commit that a search finds. */
    async matching(id: string, commit: string, search: SearchFor) {
      const { paths, contains } = search;
      const look = (kind: string) =>
        run(
          id,
          [
            "grep",
            "--name-only",
            "--full-name",
            "-z",
            ...(contains === undefined
              ? ["-a", "-e", ""]
              : ["-I", kind, "-e", contains]),
            commit,
            "--",
            ...paths.map((one) => `:(top,glob)${one.replace(/^(\.?\/)+/, "")}`),
          ],
          // So that a letter such as “Ü” is a part of a word.
          { env: { LC_ALL: "C.UTF-8" } },
        );
      const { output } = await look("-P").catch((error) => {
        // A few builds of Git know only the simpler expressions.
        if (/perl-compatible/i.test(String(error))) return look("-E");
        throw error;
      });
      // "commit:path"
      return list(output)
        .map((one) => readable(one.slice(one.indexOf(":") + 1)))
        .sort();
    },

    /** What is in a folder now, as a tree. No commit is made. */
    async snapshot(id: string, commit: string, folder: string, index: string) {
      await git(id, ["read-tree", commit], { index });
      await stage(id, { folder, index });
      return git(id, ["write-tree"], { index });
    },

    /** The paths of the files of a commit. */
    async paths(id: string, commit: string) {
      return list(
        await git(id, ["ls-tree", "-r", "-z", "--name-only", commit]),
      ).map(readable);
    },

    /** Whether a commit has one of these words in its code. Notes do not count. */
    async uses(id: string, commit: string, words: string[], except?: string) {
      const { code } = await run(id, [
        "grep",
        "--quiet",
        "-I",
        "-F",
        "-w",
        ...words.flatMap((one) => ["-e", one]),
        commit,
        "--",
        ".",
        ...["*.md", "*.lock", "package-lock.json", "pnpm-lock.yaml"].map(
          (one) => `:(exclude,glob)**/${one}`,
        ),
        ...(except ? [`:(exclude,top,literal)${except}`] : []),
        ...(except
          ? [`:(exclude)*/${except.replace(/[*?[\\]/g, "\\$&")}`]
          : []),
      ]);
      return code === 0;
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

    /**
     * Whether a file can be put at this path of a commit, and the mode of the
     * one that is there. Undefined when a link, a submodule, a folder, a file
     * in the place of a parent or a name in other capitals is in the way.
     */
    async slot(id: string, commit: string, path: string) {
      const entries = list(
        await git(id, ["ls-tree", "-r", "-t", "-z", commit]),
      );
      const parts = path.split("/");
      const wanted = new Map(
        parts.map((_, i) => {
          const name = parts.slice(0, i + 1).join("/");
          return [name.toLowerCase(), { name, last: i === parts.length - 1 }];
        }),
      );
      let mode: string | undefined;
      for (const entry of entries) {
        const tab = entry.indexOf("\t");
        const name = readable(entry.slice(tab + 1));
        const found = wanted.get(name.toLowerCase());
        if (!found) continue;
        const [is, type] = entry.slice(0, tab).split(" ") as [string, string];
        if (name !== found.name) return undefined;
        if (!found.last) {
          if (type !== "tree") return undefined;
        } else if (is === "100644" || is === "100755") mode = is;
        else return undefined;
      }
      return { mode };
    },

    /**
     * The base commit with these texts, made in the index alone, so that no link
     * of the code can lead outside. No branch moves, and the same input gives the
     * same commit.
     */
    async putTexts(
      id: string,
      base: string,
      texts: { path: string; text: string }[],
      index: string,
      message: string,
    ) {
      await git(id, ["read-tree", base], { index });
      for (const { path, text } of texts) {
        const found = await this.slot(id, base, path);
        if (!found) throw new Error("A file cannot be put there.");
        const blob = await git(id, ["hash-object", "-w", "--stdin"], {
          input: Buffer.from(text).toString("latin1"),
        });
        const mode = found.mode ?? "100644";
        await git(
          id,
          ["update-index", "--add", "--cacheinfo", `${mode},${blob},${path}`],
          { index },
        );
      }
      const tree = await git(id, ["write-tree"], { index });
      if (tree === (await git(id, ["rev-parse", `${base}^{tree}`])))
        return base;
      const date = await git(id, ["show", "-s", "--format=%cI", base]);
      return git(id, ["commit-tree", tree, "-p", base], {
        input: message,
        env: { GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date },
      });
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
      /** Tests that stay as they were written, whatever is in the folder. */
      written?: { start: string; commit: string }[];
      itemId?: string;
      /** The only files that may change. A change of any other is put back. */
      only?: string[];
    }) {
      const { source, jobId, parent, folder, index } = options;
      const { id } = source;
      const place = { index, folder };
      const branch = jobBranch(jobId);

      const problems = (await stage(id, place)).map(
        (path) =>
          `The agent made a repository of its own in “${path}”. It was left out.`,
      );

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
      const isRule = protects(ruleFiles);
      const touched = changed.filter((path) => isProtected(readable(path)));
      const rules = changed.filter(
        (path) => isRule(readable(path)) && !touched.includes(path),
      );
      const only = options.only && new Set(options.only);
      const outside = changed.filter(
        (path) =>
          only &&
          !only.has(readable(path)) &&
          !touched.includes(path) &&
          !rules.includes(path),
      );
      const back = [...touched, ...rules, ...outside];
      if (back.length > 0) {
        await git(id, ["update-index", "-z", "--force-remove", "--stdin"], {
          ...place,
          input: lines(back),
        });
        const before = await git(id, ["ls-tree", "-r", "-z", parent]);
        await git(id, ["update-index", "-z", "--index-info"], {
          ...place,
          input: lines(
            list(before).filter((one) =>
              back.includes(one.slice(one.indexOf("\t") + 1)),
            ),
          ),
        });
      }
      if (touched.length > 0)
        problems.push(
          `The agent changed protected files: ${touched.map(readable).join(", ")}. This was left out.`,
        );
      // Protected files come first: they stay as they were before.
      const restored = await keepWritten(
        id,
        options.written ?? [],
        place,
        (path) => !isProtected(path) && !isRule(path),
        options.itemId && (await find(id, handRef(options.itemId))),
      );
      const more = {
        problems,
        restored,
        rules: rules.map(readable),
        outside: outside.map(readable),
      };
      const tree = await git(id, ["write-tree"], place);
      if (tree === (await git(id, ["rev-parse", `${parent}^{tree}`])))
        return { commit: parent, ...more };
      const commit = await git(id, ["commit-tree", tree, "-p", parent], {
        input: `Save the work of an agent\n\nJob: ${jobId}\nDelivery: ${options.delivery}\n`,
      });
      await git(id, ["update-ref", branch, commit]);
      return { commit, ...more };
    },

    /**
     * What a person has changed in a folder since a commit. Nothing is left out:
     * `nested` are folders that cannot be saved, and `limits` the files that need
     * a yes of somebody else.
     */
    async look(options: {
      source: Source;
      folder: string;
      index: string;
      base: string;
    }) {
      const { source, folder, index, base } = options;
      const nested = await stage(source.id, { folder, index });
      const tree = await git(source.id, ["write-tree"], { index });
      const files = await changes(source.id, base, tree);
      const limited = protects([...source.protectedFiles, ...ruleFiles]);
      return {
        tree,
        nested,
        files: files.map((one) => ({ ...one, protected: limited(one.path) })),
      };
    },

    /** A commit with these files. No branch moves. */
    async commit(id: string, tree: string, parent: string, message: string) {
      if (tree === (await git(id, ["rev-parse", `${parent}^{tree}`])))
        return parent;
      return git(id, ["commit-tree", tree, "-p", parent], { input: message });
    },

    /** Moves a branch, but only from where it is expected to be. */
    async move(id: string, branch: string, commit: string, from?: string) {
      await git(id, [
        "update-ref",
        branch,
        commit,
        ...(from === undefined ? [] : [from]),
      ]);
    },

    /**
     * The base commit with only these files as they are in another one. No
     * branch moves, and the same input gives the same commit.
     */
    async overlay(
      id: string,
      base: string,
      commit: string,
      paths: string[],
      index: string,
    ) {
      await git(id, ["read-tree", base], { index });
      const wanted = new Set(paths);
      await git(id, ["update-index", "-z", "--index-info"], {
        index,
        input: lines(
          list(await git(id, ["ls-tree", "-r", "-z", commit])).filter((one) =>
            wanted.has(readable(one.slice(one.indexOf("\t") + 1))),
          ),
        ),
      });
      const tree = await git(id, ["write-tree"], { index });
      const date = await git(id, ["show", "-s", "--format=%cI", commit]);
      return git(id, ["commit-tree", tree, "-p", base], {
        input: "The new tests without the change\n",
        env: { GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date },
      });
    },

    /**
     * The change between two commits as a patch. Binary files are only named.
     * With `since` set to "branch point" it is what the later one added.
     */
    async patch(id: string, from: string, to: string, since?: "branch point") {
      const range = since ? [`${from}...${to}`] : [from, to];
      return readable(
        (
          await run(id, [
            "diff",
            "--no-ext-diff",
            "--no-textconv",
            "--no-color",
            "--no-renames",
            ...range,
            "--",
          ])
        ).output,
      );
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

    main,
    isIn,

    /**
     * Makes the commit that main shall get: one new file on top of it. Both are
     * saved as for a merge, and nothing has moved yet.
     */
    async addFile(
      source: Source,
      jobId: string,
      path: string,
      text: string,
      message: string,
    ) {
      const { id } = source;
      const old = await main(source);
      const tree = await treeWith(id, old, path, text, jobId);
      const planned = await git(id, ["commit-tree", tree, "-p", old], {
        input: message,
      });
      await git(id, ["update-ref", "--stdin"], {
        input: `update ${mergeRef(jobId, "old")} ${old}\nupdate ${mergeRef(jobId, "planned")} ${planned}\n`,
      });
      return { old, planned };
    },

    /**
     * Makes the commit that main shall get: the work of a ticket on top of main,
     * or its opposite. Both are saved before it is returned. The same input gives
     * the same commit.
     */
    async plan(options: {
      source: Source;
      jobId: string;
      main: string;
      commit: string;
      takeBack: boolean;
      message: string;
    }): Promise<{ commit: string } | { conflicts: string[] }> {
      const { id } = options.source;
      const { commit, takeBack } = options;
      const { code, output } = await run(id, [
        "merge-tree",
        "--write-tree",
        "--no-messages",
        "--name-only",
        "-z",
        ...(takeBack ? [`--merge-base=${commit}`] : []),
        options.main,
        takeBack ? `${commit}^` : commit,
      ]);
      const [tree, ...names] = list(output) as [string, ...string[]];
      if (code !== 0) return { conflicts: names.map(readable) };
      const date = await git(id, ["show", "-s", "--format=%cI", commit]);
      // One parent only: after a take back the ticket can be merged again.
      const made = await git(id, ["commit-tree", tree, "-p", options.main], {
        input: Buffer.from(options.message).toString("latin1"),
        env: { GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date },
      });
      await git(id, ["update-ref", "--stdin"], {
        input: `update ${mergeRef(options.jobId, "old")} ${options.main}\nupdate ${mergeRef(options.jobId, "planned")} ${made}\n`,
      });
      return { commit: made };
    },

    async planned(id: string, jobId: string) {
      const old = await find(id, mergeRef(jobId, "old"));
      const planned = await find(id, mergeRef(jobId, "planned"));
      return old && planned ? { old, planned } : undefined;
    },

    /**
     * Moves main where it comes from, only if it is still where it was. Called
     * again after it was moved, it finishes what is left.
     */
    async moveMain(
      source: Source,
      jobId: string,
      old: string,
      planned: string,
      moved?: () => void,
    ): Promise<"moved" | "changed"> {
      const { id, place, mainBranch } = source;
      const folder = await stat(place).then(
        (s) => s.isDirectory(),
        () => false,
      );
      if (folder)
        return moveInFolder({
          place,
          branch: mainBranch,
          from: { repository: at(id), ref: mergeRef(jobId, "planned") },
          through: `refs/asmodeus/${jobId}`,
          old,
          planned,
          ...(options.path ? { path: options.path } : {}),
          ...(moved ? { moved } : {}),
        });
      const there = async () => {
        const now = await main(source);
        return now === planned || (await isIn(id, planned, now));
      };
      if (await there()) return "moved";
      try {
        await git(
          id,
          [
            "push",
            "--quiet",
            "--no-recurse-submodules",
            `--force-with-lease=refs/heads/${mainBranch}:${old}`,
            "--",
            place,
            `${planned}:refs/heads/${mainBranch}`,
          ],
          reaching(source),
        );
      } catch (error) {
        if (await there()) return "moved";
        if ((await main(source)) !== old) return "changed";
        throw new NeedsPerson(
          `The main branch at “${place}” did not take the change. Look if it may be written there.`,
          { cause: error },
        );
      }
      moved?.();
      return "moved";
    },

    /**
     * Puts the files of an earlier commit on top of the branch of the ticket.
     * Nothing is thrown away.
     */
    async goBack(id: string, itemId: string, commit: string) {
      const branch = itemBranch(itemId);
      const tip = await find(id, branch);
      if (!tip) throw new Error("This ticket has no work yet.");
      const tree = await git(id, ["rev-parse", `${commit}^{tree}`]);
      if (tree === (await git(id, ["rev-parse", `${tip}^{tree}`]))) return tip;
      const made = await git(id, ["commit-tree", tree, "-p", tip], {
        input: "Go back to an earlier commit\n",
      });
      await git(id, ["update-ref", branch, made, tip]);
      return made;
    },

    /**
     * Keeps the commit that the folder of a job was made from. The branch of the
     * ticket may move while the agent works, and its work is not on top of that.
     */
    begin: (id: string, jobId: string, commit: string) =>
      git(id, ["update-ref", jobBranch(jobId), commit]),

    /** Moves the branch of the ticket, after the server has taken the work. */
    accept: (id: string, itemId: string, commit: string) =>
      git(id, ["update-ref", itemBranch(itemId), commit]),
  };
}

export type Git = ReturnType<typeof createGit>;
