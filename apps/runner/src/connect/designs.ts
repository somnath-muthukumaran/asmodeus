// Tells the server which drawn screens stand in the folder docs/design of each
// repository: from the folder on this computer, or from the main branch of an
// address. Files are only read. Links are never followed.

import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { lstat, open, readdir } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import type { Repository } from "@asmodeus/contracts";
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
  "repositories" | "reportDesigns" | "sendDesign"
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
      return [{ file, fingerprint }];
    });
    const all = print(JSON.stringify(files));
    if (told.get(repository.id) === all) return;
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
    for (const one of await server.repositories()) {
      if (signal?.aborted) break;
      if (far(one.place) && !addresses) continue;
      try {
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
