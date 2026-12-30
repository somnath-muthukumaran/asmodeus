// The pictures that a run of tests made. They are read before the folders of the
// run are removed, and are only ever files of those folders.
import { constants } from "node:fs";
import { open, readdir } from "node:fs/promises";
import { join } from "node:path";
import { cover } from "../sandbox/secrets.ts";

export interface Picture {
  name: string;
  bytes: Uint8Array;
}

/** A folder that was checked out, with what was in it then. */
export interface Looked {
  folder: string;
  committed: Set<string>;
  /** Put before each name, for a folder beside the tested one. */
  before?: string;
}

export const mostPictures = 20;
export const largestPicture = 5_000_000;
/** More than this is not looked through. */
const mostEntries = 100_000;

const starts = (bytes: Buffer, at: number, what: string) =>
  bytes.subarray(at, at + what.length).toString("latin1") === what;
/** By the first bytes, never by the name. */
const isPicture = (bytes: Buffer) =>
  starts(bytes, 0, "\x89PNG\r\n\x1a\n") ||
  starts(bytes, 0, "\xff\xd8\xff") ||
  (starts(bytes, 0, "RIFF") && starts(bytes, 8, "WEBP"));
const failed = (name: string) => (/fail|diff|actual|error/i.test(name) ? 0 : 1);

/**
 * The content of a file that is a picture. A link is not followed, and a file
 * that has a second name somewhere else is left alone.
 */
async function read(path: string) {
  const file = await open(
    path,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  ).catch(() => undefined);
  if (!file) return undefined;
  try {
    const about = await file.stat();
    if (!about.isFile() || about.nlink > 1 || about.size > largestPicture)
      return undefined;
    const bytes = await file.readFile();
    return bytes.length <= largestPicture && isPicture(bytes)
      ? bytes
      : undefined;
  } finally {
    await file.close();
  }
}

/**
 * What is new in these folders and is a picture. Nothing may run in them any
 * more. Those whose names tell of a failure come first.
 */
export async function collectPictures(folders: Looked[]): Promise<Picture[]> {
  const found: { name: string; path: string }[] = [];
  let entries = 0;
  for (const { folder, committed, before = "" } of folders) {
    const left = [""];
    while (left.length && entries < mostEntries) {
      const inside = left.pop() as string;
      const all = await readdir(join(folder, inside), {
        withFileTypes: true,
      }).catch(() => []);
      for (const entry of all) {
        entries++;
        const name = inside ? `${inside}/${entry.name}` : entry.name;
        if (entry.isDirectory()) {
          if (entry.name !== "node_modules" && entry.name !== ".git")
            left.push(name);
        } else if (
          entry.isFile() &&
          /\.(png|jpe?g|webp)$/i.test(entry.name) &&
          !committed.has(name)
        )
          found.push({ name: `${before}${name}`, path: join(folder, name) });
      }
    }
  }
  found.sort(
    (a, b) => failed(a.name) - failed(b.name) || a.name.localeCompare(b.name),
  );
  const pictures: Picture[] = [];
  for (const { name, path } of found) {
    if (pictures.length === mostPictures) break;
    const bytes = await read(path).catch(() => undefined);
    if (bytes) pictures.push({ name: cover(name), bytes });
  }
  return pictures;
}
