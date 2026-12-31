// Finds the repositories in a folder, or fetches the one of an address, and
// reads them. Only code looks, and nothing of a repository is run.
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { lstat, mkdir, readdir, readFile, realpath } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, join, relative } from "node:path";
import type { FoundRepository } from "@asmodeus/contracts";
import type { Computer } from "../computer.ts";
import { isAddress, signIn } from "../jobs/git.ts";
import { protects } from "../sandbox/protected.ts";
import { holdsSecret } from "../sandbox/secrets.ts";
import { detect, type Files } from "./detect.ts";

/** Something that a person is told in plain words. */
export class Problem extends Error {}

export const protectedFiles = [".env*", "*.pem", "secrets/**"];

const secretFile = protects([
  ".env*",
  "*.pem",
  "*.key",
  "*.p12",
  "*.pfx",
  "*.jks",
  "*.keystore",
  "id_rsa*",
  "id_ed25519*",
  "id_ecdsa*",
  "secrets/**",
]);
const example = /(^|\/)\.env(\.\w+)?\.(example|sample|template|dist)$/;
/** Files that are never put into Git by us. */
export const isSecret = (path: string) =>
  secretFile(path) && !example.test(path);

/** Git in a folder, with hooks off and nothing that starts a program. */
export function git(
  folder: string,
  args: string[],
  options: { env?: NodeJS.ProcessEnv; input?: string } = {},
) {
  return new Promise<{ code: number; output: string; problem: string }>(
    (done) => {
      const child = execFile(
        "git",
        [
          "-c",
          "core.hooksPath=/dev/null",
          "-c",
          "core.fsmonitor=false",
          // It would start the program that checks signatures.
          "-c",
          "log.showSignature=false",
          "-c",
          "gc.auto=0",
          "-c",
          "maintenance.auto=false",
          ...args,
        ],
        {
          cwd: folder,
          maxBuffer: 1 << 28,
          timeout: 600_000,
          env: {
            ...process.env,
            LC_ALL: "C",
            GIT_TERMINAL_PROMPT: "0",
            GIT_DIR: undefined,
            GIT_WORK_TREE: undefined,
            GIT_INDEX_FILE: undefined,
            ...options.env,
          },
        },
        (error, output, problem) => {
          const code = error ? error.code : 0;
          done({
            code: typeof code === "number" ? code : 128,
            output,
            problem,
          });
        },
      );
      child.stdin?.on("error", () => {});
      child.stdin?.end(options.input ?? "");
    },
  );
}

/** What Git answers, or nothing when it does not. */
const said = async (folder: string, ...args: string[]) => {
  const { code, output } = await git(folder, args);
  return code === 0 ? output.trim() : undefined;
};
const zeros = (output: string) => output.split("\0").filter(Boolean);

const skipped = new Set(["node_modules", "vendor", "target", "dist", ".venv"]);
const depth = 4;
export const most = 50;

const kind = (path: string) => lstat(path).catch(() => undefined);

/** The folders with a repository, in a folder and below it. */
async function repositories(root: string) {
  const found: string[] = [];
  const walk = async (folder: string, level: number) => {
    if (found.length >= most) return;
    const own = await kind(join(folder, ".git"));
    // A file there is a second folder of a repository that lies elsewhere.
    if (own?.isDirectory() || (own?.isFile() && folder === root))
      return void found.push(folder);
    if (own || level >= depth) return;
    const entries = await readdir(folder, { withFileTypes: true }).catch(
      () => [],
    );
    for (const one of entries.sort((a, b) => a.name.localeCompare(b.name)))
      if (
        one.isDirectory() &&
        !one.name.startsWith(".") &&
        !skipped.has(one.name)
      )
        await walk(join(folder, one.name), level + 1);
  };
  await walk(root, 0);
  return found;
}

/** The files of a folder without Git. Links are not followed. */
export async function filesOf(root: string): Promise<Files> {
  const paths: string[] = [];
  const walk = async (folder: string, level: number) => {
    const entries = await readdir(folder, { withFileTypes: true }).catch(
      () => [],
    );
    for (const one of entries) {
      if (paths.length >= 5000) return;
      const path = join(folder, one.name);
      if (one.isFile()) paths.push(relative(root, path));
      else if (one.isDirectory() && level < 6 && !skipped.has(one.name))
        if (one.name !== ".git") await walk(path, level + 1);
    }
  };
  await walk(root, 0);
  return {
    paths,
    async read(path) {
      if (!paths.includes(path) || isSecret(path)) return undefined;
      const size = (await kind(join(root, path)))?.size ?? 0;
      return size > 1_000_000
        ? undefined
        : readFile(join(root, path), "utf8").catch(() => undefined);
    },
  };
}

/** The files of a commit. Links and other repositories are left out. */
export async function filesAt(folder: string, commit: string): Promise<Files> {
  const listed = await said(folder, "ls-tree", "-r", "-z", "-l", commit);
  const sizes = new Map<string, number>();
  for (const line of zeros(listed ?? "")) {
    const [about, path] = line.split("\t") as [string, string];
    const [mode, , , size] = about.split(/\s+/);
    if (mode?.startsWith("100")) sizes.set(path, Number(size));
  }
  return {
    paths: [...sizes.keys()],
    async read(path) {
      const size = sizes.get(path);
      if (size === undefined || size > 1_000_000 || isSecret(path))
        return undefined;
      const { code, output } = await git(folder, [
        "cat-file",
        "blob",
        `${commit}:${path}`,
      ]);
      return code === 0 ? output : undefined;
    },
  };
}

/** The main branch: what the other side names, a usual name, or the current. */
async function mainOf(folder: string) {
  const branches = (
    (await said(folder, "for-each-ref", "--format=%(refname)", "refs/heads")) ??
    ""
  )
    .split("\n")
    .filter(Boolean)
    .map((name) => name.slice("refs/heads/".length));
  const origin = (
    await said(folder, "symbolic-ref", "-q", "refs/remotes/origin/HEAD")
  )?.slice("refs/remotes/origin/".length);
  const current = await said(folder, "symbolic-ref", "-q", "--short", "HEAD");
  return [origin, "main", "master", "trunk", current, branches[0]].find(
    (name) => name && branches.includes(name),
  );
}

/** Changed and new files that are not in Git. */
async function unsaved(folder: string) {
  // A filter would be a program that the folder names.
  const filters =
    (await said(
      folder,
      "config",
      "--local",
      "--includes",
      "--name-only",
      "--get-regexp",
      "^filter\\.",
    )) ?? "";
  const off = [...new Set(filters.split("\n").filter(Boolean))].flatMap(
    (name) => ["-c", `${name}=`],
  );
  const { output } = await git(folder, [
    ...off,
    // Looking must not write the index.
    "--no-optional-locks",
    "status",
    "--porcelain",
    "-z",
    "--untracked-files=all",
    "--ignore-submodules=all",
  ]);
  const lines = zeros(output);
  let count = 0;
  for (let i = 0; i < lines.length; i++, count++)
    // A renamed file is followed by its old name.
    if (/^([RC].|.[RC]) /.test(lines[i] as string)) i++;
  return count;
}

const nothing = {
  languages: [],
  run: { kind: "tests_only" as const, settings: [] },
  hasTests: false,
  hasRules: false,
  missing: [],
};

/** One repository, or one folder without Git. */
export async function look(
  folder: string,
  computer: Computer,
): Promise<Omit<FoundRepository, "key" | "name">> {
  const base = {
    place: folder,
    unsaved: 0,
    protectedFiles,
    ...nothing,
  };
  if (!(await kind(join(folder, ".git"))))
    return {
      ...base,
      ...(await detect(await filesOf(folder), computer)),
      git: "none",
    };
  const branch = await mainOf(folder);
  const commit =
    branch &&
    (await said(folder, "rev-parse", `refs/heads/${branch}^{commit}`));
  if (!commit)
    return {
      ...base,
      ...(await detect(await filesOf(folder), computer)),
      git: "empty",
    };
  const changedAt = await said(folder, "show", "-s", "--format=%cI", commit);
  return {
    ...base,
    ...(await detect(await filesAt(folder, commit), computer)),
    git: "ready",
    unsaved: await unsaved(folder),
    mainBranch: branch,
    commit,
    ...(changedAt ? { changedAt } : {}),
  };
}

const unreachable =
  "You have no access to this repository, or it does not exist. Sign in to Git for it in your terminal, then try again.";

/** Refuses what is not an address that can be fetched safely. */
export function checkAddress(address: string) {
  const no = () => {
    throw new Problem(
      "Use an address that starts with https:// or ssh://, or looks like git@host:path.",
    );
  };
  // Nothing that Git or ssh could take for an option or a program.
  if (/[\s\\]|::|^-/.test(address) || !isAddress(address)) no();
  const short = /^[\w.-]+@([\w.-]+):(.*)$/.exec(address);
  if (short && !address.includes("://")) {
    if (short[1]?.startsWith("-") || short[2]?.startsWith("-")) no();
    return;
  }
  let url: URL | undefined;
  try {
    url = new URL(address);
  } catch {}
  if (!url || !["https:", "ssh:"].includes(url.protocol)) return no();
  if (url.hostname.startsWith("-") || url.username.startsWith("-")) no();
  if (url.password || holdsSecret(address))
    throw new Problem(
      "Leave the password or key out of the address. Git uses your own sign-in.",
    );
}

export const idOf = (place: string) =>
  `c${createHash("sha256").update(place).digest("hex").slice(0, 24)}`;

/** Fetches an address into the folder of the runner, and reads it. */
async function lookAtAddress(
  address: string,
  data: string,
  computer: Computer,
): Promise<FoundRepository> {
  checkAddress(address);
  const folder = join(data, "addresses", `${idOf(address)}.git`);
  await mkdir(folder, { recursive: true, mode: 0o700 });
  if (!existsSync(join(folder, "HEAD")))
    await git(folder, ["init", "--quiet", "--bare", "--template="]);
  const env = signIn();
  const ask = async (args: string[]) => {
    const answer = await git(folder, args, { env });
    if (answer.code !== 0) throw new Problem(unreachable);
    return answer.output;
  };
  const heads = await ask(["ls-remote", "--symref", "--", address, "HEAD"]);
  await ask([
    "fetch",
    "--quiet",
    "--prune",
    "--no-tags",
    "--no-recurse-submodules",
    "--",
    address,
    "+refs/heads/*:refs/heads/*",
  ]);
  const named = /^ref: refs\/heads\/(\S+)\s+HEAD/m.exec(heads)?.[1];
  if (named) await git(folder, ["symbolic-ref", "HEAD", `refs/heads/${named}`]);
  const branch = (await said(
    folder,
    "rev-parse",
    "-q",
    "--verify",
    `refs/heads/${named}`,
  ))
    ? named
    : await mainOf(folder);
  const commit =
    branch &&
    (await said(folder, "rev-parse", `refs/heads/${branch}^{commit}`));
  const name =
    address
      .replace(/\/+$/, "")
      .split(/[/:]/)
      .at(-1)
      ?.replace(/\.git$/, "") || "repository";
  const base = {
    key: name,
    name,
    place: address,
    unsaved: 0,
    protectedFiles,
    ...nothing,
  };
  if (!commit) return { ...base, git: "empty" };
  const changedAt = await said(folder, "show", "-s", "--format=%cI", commit);
  return {
    ...base,
    ...(await detect(await filesAt(folder, commit), computer)),
    git: "ready",
    mainBranch: branch,
    commit,
    ...(changedAt ? { changedAt } : {}),
  };
}

/** A folder or an address that a person named. */
export async function lookAt(
  from: string,
  options: { data: string; computer: Computer; home?: string },
): Promise<FoundRepository[]> {
  const { data, computer, home = homedir() } = options;
  const text = from.trim();
  const folder = text === "~" ? home : text.replace(/^~\//, `${home}/`);
  if (!folder.startsWith("/")) {
    if (!text.includes(":"))
      throw new Problem("Name the whole folder, such as ~/code/shop.");
    return [await lookAtAddress(text, data, computer)];
  }
  const root = await realpath(folder).catch(() => undefined);
  if (!root || !(await kind(root))?.isDirectory())
    throw new Problem("There is no folder with this name.");
  if (root === "/" || root === (await realpath(home).catch(() => home)))
    throw new Problem(
      "Choose the folder of the project, not all of your files.",
    );
  const found = await repositories(root);
  if (!found.length) {
    for (let up = dirname(root); up !== "/" && up !== home; up = dirname(up))
      if (await kind(join(up, ".git")))
        throw new Problem(
          `This folder is part of the repository in “${up}”. Choose that folder.`,
        );
    found.push(root);
  }
  const names = new Set<string>();
  const all: FoundRepository[] = [];
  for (const one of found) {
    let name = basename(one);
    for (let n = 2; names.has(name.toLowerCase()); n++)
      name = `${basename(one)}-${n}`;
    names.add(name.toLowerCase());
    all.push({
      key: relative(root, one) || ".",
      name,
      ...(await look(one, computer)),
    });
  }
  return all;
}

/** Reads the repositories of an app again. They keep their keys and names. */
export async function lookAtEach(
  repositories: Pick<FoundRepository, "key" | "name" | "place">[],
  options: Parameters<typeof lookAt>[1],
): Promise<FoundRepository[]> {
  const all: FoundRepository[] = [];
  for (const { key, name, place } of repositories) {
    const found = await lookAt(place, options).catch((error) => {
      if (error instanceof Problem)
        throw new Problem(`“${name}”: ${error.message}`);
      throw error;
    });
    // One that has others below it is read for itself.
    const one = found.find((other) => other.key === ".") ?? found[0];
    if (one) all.push({ ...one, key, name });
  }
  return all;
}
