// Tells the server which drawn screens stand in the folder docs/design of each
// repository: from the folder on this computer, or from the main branch of an
// address. What was drawn in the app is written into the folder on this computer,
// as long as nobody else has changed the file. Links are never followed.

import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { constants } from "node:fs";
import {
  lstat,
  mkdir,
  open,
  readdir,
  rename,
  rm,
  rmdir,
  writeFile,
} from "node:fs/promises";
import { dirname, join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import type { DesignFile, DesignWrite, Repository } from "@asmodeus/contracts";
import type { MessageClient } from "../chat/client.ts";
import { createGit, isAddress, NeedsPerson } from "../jobs/git.ts";
import { Away, Refused } from "../jobs/server.ts";
import { holdsSecret } from "../sandbox/secrets.ts";
import { idOf } from "./read.ts";

const folder = ["docs", "design"];
const above = `${folder.join("/")}/`;
const most = 1000;
const longest = 1_000_000;
const depth = 6;

type Server = Pick<
  MessageClient,
  "repositories" | "reportDesigns" | "sendDesign" | "designWrites"
>;
type Texts = Map<string, string>;

const print = (text: string) => createHash("sha256").update(text).digest("hex");
const isScreen = (name: string) => /[^/]\.html$/i.test(name);

async function textOf(path: string) {
  // Something else could have taken its place since it was listed.
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const { size } = await file.stat();
    return size <= longest ? await file.readFile("utf8") : undefined;
  } finally {
    await file.close();
  }
}

/** The screens in the folder of a person. Nothing when it is not there. */
export async function inFolder(place: string): Promise<Texts | undefined> {
  if (!(await lstat(place).catch(() => undefined))?.isDirectory())
    return undefined;
  const found: Texts = new Map();
  let root = place;
  for (const name of folder) {
    root = join(root, name);
    if (!(await lstat(root).catch(() => undefined))?.isDirectory())
      return found;
  }
  const walk = async (under: string, level: number) => {
    const entries = await readdir(join(root, under), {
      withFileTypes: true,
    }).catch(() => []);
    for (const one of entries.sort((a, b) => (a.name < b.name ? -1 : 1))) {
      if (found.size >= most || one.name.startsWith(".")) continue;
      const path = under ? `${under}/${one.name}` : one.name;
      if (one.isDirectory() && level < depth) await walk(path, level + 1);
      if (!one.isFile() || !isScreen(one.name)) continue;
      const text = await textOf(join(root, path)).catch(() => undefined);
      if (text !== undefined) found.set(path, text);
    }
  };
  await walk("", 1);
  return found;
}

/** Whether each folder above a file is a real one. Makes those that are missing. */
async function reach(place: string, folders: string[], make: boolean) {
  let at = place;
  for (const name of folders) {
    at = join(at, name);
    const there = await lstat(at).catch(() => undefined);
    if (there ? !there.isDirectory() : !make) return undefined;
    if (!there) await mkdir(at);
  }
  return at;
}

/** Writes one drawn screen, when the file is still the one it was drawn from. */
export async function writeDesign(
  place: string,
  { file, before, text }: DesignWrite,
): Promise<void> {
  const parts = file.split("/");
  const name = parts.pop() as string;
  if (
    !isScreen(file) ||
    parts.length >= depth ||
    [...parts, name].some(
      (one) => !one || one.startsWith(".") || /[\\\p{Cc}]/u.test(one),
    ) ||
    (text !== undefined && (text.length > longest || holdsSecret(text)))
  )
    return;
  if (!(await lstat(place).catch(() => undefined))?.isDirectory()) return;
  const under = await reach(place, [...folder, ...parts], text !== undefined);
  if (!under) return;
  const at = join(under, name);
  const there = await lstat(at).catch(() => undefined);
  if (there && !there.isFile()) return;
  const now = there ? await textOf(at) : undefined;
  if ((now === undefined ? undefined : print(now)) !== before) return;
  // One that is too large to be read is nobody's draft.
  if (there && now === undefined) return;
  if (text === undefined) {
    await rm(at, { force: true });
    // Only an empty folder goes.
    if (parts.length) await rmdir(dirname(at)).catch(() => {});
    return;
  }
  const beside = join(under, `.${name}.new`);
  await rm(beside, { force: true });
  await writeFile(beside, text, { flag: "wx" });
  await rename(beside, at);
}

/**
 * Which files the person of this computer changed last: what is not saved in Git
 * yet, and what they saved there themselves. Nothing without Git.
 */
export async function changedHere(
  place: string,
  files: string[],
  path = process.env.PATH ?? "/usr/bin:/bin",
): Promise<Set<string>> {
  // The settings of the folder must not start a program.
  const safe = ["core.fsmonitor=false", "log.showSignature=false"];
  const git = (...args: string[]) =>
    new Promise<string | undefined>((done) => {
      execFile(
        "git",
        [
          "--no-optional-locks",
          "--literal-pathspecs",
          ...safe.flatMap((one) => ["-c", one]),
          ...args,
        ],
        {
          cwd: place,
          maxBuffer: 1 << 26,
          timeout: 20_000,
          env: {
            PATH: path,
            HOME: process.env.HOME,
            LC_ALL: "C",
            GIT_TERMINAL_PROMPT: "0",
            GIT_NO_LAZY_FETCH: "1",
          },
        },
        (error, output) => done(error ? undefined : output),
      );
    });
  const mine = new Set<string>();
  const open = await git(
    "status",
    "--porcelain",
    "-z",
    "--no-renames",
    "--untracked-files=all",
    "--",
    folder.join("/"),
  );
  if (open === undefined) return mine;
  const top = (await git("rev-parse", "--show-prefix"))?.trim() ?? "";
  const unsaved = new Set(open.split("\0").map((line) => line.slice(3)));
  const me = (await git("config", "user.email"))?.trim();
  for (const file of files) {
    if (unsaved.has(`${top}${above}${file}`)) {
      mine.add(file);
      continue;
    }
    if (!me) continue;
    const by = await git("log", "-1", "--format=%ae", "--", `${above}${file}`);
    if (by?.trim() === me) mine.add(file);
  }
  return mine;
}

export function createDesignLook(options: {
  data: string;
  path?: string;
  server: Server;
  /** Whether a place is an address instead of a folder on this computer. */
  far?: (place: string) => boolean;
}) {
  const { data, path, server, far = isAddress } = options;
  const git = createGit({ data, ...(path ? { path } : {}) });
  /** What the server was told last of each repository. */
  const told = new Map<string, string>();

  const onMain = async ({ place, mainBranch }: Repository): Promise<Texts> => {
    const source = { id: idOf(place), place, mainBranch, protectedFiles: [] };
    const main = await git.main(source);
    const found: Texts = new Map();
    for (const file of await git.paths(source.id, main)) {
      if (!file.startsWith(above) || !isScreen(file)) continue;
      if (found.size >= most) break;
      const text = await git.read(source.id, main, file);
      if (text !== undefined && text.length <= longest)
        found.set(file.slice(above.length), text);
    }
    return found;
  };

  const tell = async (repository: Repository) => {
    const texts = far(repository.place)
      ? await onMain(repository)
      : await inFolder(repository.place);
    if (!texts) return;
    const byPrint = new Map<string, string>();
    const files = [...texts].flatMap(([file, text]) => {
      if (holdsSecret(text)) return [];
      const fingerprint = print(text);
      byPrint.set(fingerprint, text);
      return [{ file, fingerprint } as DesignFile];
    });
    const all = print(JSON.stringify(files));
    if (told.get(repository.id) === all) return;
    const mine = far(repository.place)
      ? undefined
      : await changedHere(
          repository.place,
          files.map((one) => one.file),
          path,
        );
    for (const one of files) if (mine?.has(one.file)) one.mine = true;
    const report = () => server.reportDesigns(repository.id, { files });
    const { fingerprints } = await report();
    for (const one of fingerprints) {
      const text = byPrint.get(one);
      if (text !== undefined) await server.sendDesign(repository.id, text);
    }
    if (fingerprints.length) await report();
    told.set(repository.id, all);
  };

  /** Looks once. Addresses only when asked, because that needs the network. */
  return async (addresses: boolean, signal?: AbortSignal) => {
    const problems: string[] = [];
    const writes = await server.designWrites().catch((error) => {
      // Who may only look at designs has nothing to write.
      if (error instanceof Refused) return [];
      throw error;
    });
    for (const one of await server.repositories()) {
      if (signal?.aborted) break;
      if (far(one.place) && !addresses) continue;
      try {
        if (!far(one.place))
          for (const write of writes)
            if (write.repositoryId === one.id)
              await writeDesign(one.place, write);
        await tell(one);
      } catch (error) {
        if (error instanceof Away) throw error;
        // Who may only look at designs has nothing to tell.
        if (error instanceof Refused) continue;
        problems.push(
          error instanceof NeedsPerson
            ? error.message
            : "The designs of a repository were not read.",
        );
      }
    }
    return problems;
  };
}

export function createDesigns(
  options: Parameters<typeof createDesignLook>[0] & {
    log: (text: string) => void;
    every?: number;
  },
) {
  const { log, every = 5000 } = options;
  const closing = new AbortController();
  const look = createDesignLook(options);
  const loop = async () => {
    let said = "";
    for (let turn = 0; !closing.signal.aborted; turn++) {
      const addresses = turn % 12 === 0;
      const problems = await look(addresses, closing.signal).catch(() => []);
      const now = [...new Set(problems)].join("\n");
      if (now && now !== said) log(now);
      if (now || addresses) said = now;
      await sleep(every, undefined, { signal: closing.signal }).catch(() => {});
    }
  };
  const looping = loop();
  return {
    async close() {
      closing.abort();
      await looping;
    },
  };
}
