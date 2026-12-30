// Folders and repositories for the tests of connecting.
import { execFileSync } from "node:child_process";
import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  realpath,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { Computer } from "../computer.ts";

export type Files = Record<string, string>;

export const computer: Computer = {
  node: { version: "22.0.0" },
  python: { version: "3.13" },
  go: { version: "1.27" },
  rust: { version: "1.90" },
  java: { version: "21.0.1" },
  ruby: { version: "3.4" },
  php: { version: "8.3" },
  composer: { version: "2.0" },
};

export const temporary = async () =>
  realpath(await mkdtemp(join(tmpdir(), "connect-")));

export async function write(folder: string, files: Files) {
  for (const [path, text] of Object.entries(files)) {
    await mkdir(dirname(join(folder, path)), { recursive: true });
    await writeFile(join(folder, path), text);
  }
}

export const run = (folder: string, ...args: string[]) =>
  execFileSync(
    "git",
    ["-C", folder, "-c", "user.name=t", "-c", "user.email=t@t.test", ...args],
    { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] },
  ).trim();

/** A repository with one commit on main. */
export async function repository(folder: string, files: Files) {
  await mkdir(folder, { recursive: true });
  await write(folder, files);
  run(folder, "init", "-q", "-b", "main");
  run(folder, "add", "-A", "-f");
  run(folder, "commit", "-qm", "one", "--allow-empty");
  return folder;
}

/** Every file with what it holds, also those of Git. */
export async function picture(folder: string) {
  const all: Record<string, string> = {};
  const walk = async (at: string) => {
    for (const one of await readdir(at, { withFileTypes: true })) {
      const path = join(at, one.name);
      // New objects may be written. Nothing that is there may change.
      if (path === join(folder, ".git/objects")) continue;
      if (one.isDirectory()) await walk(path);
      else all[path] = (await readFile(path)).toString("base64");
    }
  };
  await walk(folder);
  return all;
}
