// Drawn screens as an agent works on them: one folder for each screen in the
// folder of the agent, and one HTML file in it for each state. What it leaves
// there is read without following links, and checked before anybody sees it.
import { constants } from "node:fs";
import { lstat, mkdir, open, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { DrawnFile, ScreenFileState } from "@asmodeus/contracts";
import { holdsSecret } from "../sandbox/secrets.ts";

const longest = 200_000;
/** All files of one hand-in together. */
const mostTogether = 6_000_000;

const names: Record<ScreenFileState, string> = {
  main: "default.html",
  empty: "empty.html",
  loading: "loading.html",
  error: "error.html",
};
const states = Object.keys(names) as ScreenFileState[];

/** What an agent draws: the names of the screens, and what stands there now. */
export interface Drawing {
  rows: string[];
  files: DrawnFile[];
}

const folderOf = (name: string) =>
  name
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .join("-") || "screen";
const fileOf = (name: string, state: ScreenFileState) =>
  `${folderOf(name)}/${names[state]}`;

/** Puts the files that stand there now into a folder. */
export async function layOut(folder: string, files: DrawnFile[]) {
  const written: string[] = [];
  for (const one of files) {
    const file = fileOf(one.name, one.fileState);
    await mkdir(join(folder, folderOf(one.name)), {
      recursive: true,
      mode: 0o700,
    });
    await writeFile(join(folder, file), one.text, { mode: 0o600 });
    written.push(file);
  }
  return written;
}

/** How a file has to look, and where it goes. */
export function rulesOf({ rows, files }: Drawing, folder: string): string {
  const there = new Set(files.map((one) => fileOf(one.name, one.fileState)));
  const list = rows.map((row) => {
    const now = states.flatMap((state) =>
      there.has(fileOf(row, state)) ? [names[state]] : [],
    );
    return `- ${row}: ${folderOf(row)}/ (${now.length ? `there now: ${now.join(", ")}` : "nothing yet"})`;
  });
  return [
    `Write the screens as HTML files into the folder you start in, ${folder}. Each screen has a folder, and each state one file: ${names.main} for the main state, ${names.empty} when there is nothing yet, ${names.loading} while it loads, ${names.error} when it fails.`,
    list.join("\n"),
    "Each file is one whole page that stands alone, below 200,000 characters: its styles in a <style> element, its pictures as inline SVG. No script, no attribute that runs one, and nothing from an address or another file: such a file is not taken. Light and dark follow prefers-color-scheme. It fits a window of 1200 × 760 and works when it is narrower.",
    "Write only files that change. Leave no other files.",
  ].join("\n\n");
}

async function textOf(folder: string, name: string, state: ScreenFileState) {
  const under = join(folder, folderOf(name));
  if (!(await lstat(under).catch(() => undefined))?.isDirectory())
    return undefined;
  const file = await open(
    join(under, names[state]),
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  ).catch(() => undefined);
  if (!file) return undefined;
  try {
    const about = await file.stat();
    if (!about.isFile()) return undefined;
    // Four bytes at most are one sign.
    return about.size > longest * 4
      ? "x".repeat(longest + 1)
      : await file.readFile("utf8");
  } finally {
    await file.close();
  }
}

/** What keeps a file from being shown, in words for the agent. */
function wrongWith(text: string): string | undefined {
  // As the server counts it.
  if (Buffer.byteLength(text) > longest) return "is too long";
  if (!text.trim()) return "is empty";
  if (/<script\b/i.test(text)) return "has a script";
  if (/<[^>]*\son[a-z]+\s*=/i.test(text))
    return "has an attribute that runs a script";
  if (
    /<(?:iframe|object|embed|base|link)\b/i.test(text) ||
    /\b(?:src|srcset|poster|action)\s*=\s*["']?\s*(?!data:|#|["'\s>])/i.test(
      text,
    ) ||
    /url\(\s*["']?\s*(?!data:|#)/i.test(text) ||
    /@import\b/i.test(text)
  )
    return "takes something from an address or another file";
  if (holdsSecret(text))
    return "holds something that looks like a key or a password";
  return undefined;
}

/**
 * The files that the agent changed or made. `main` asks for the main state of
 * every screen.
 */
export async function collect(
  folder: string,
  { rows, files }: Drawing,
  main = false,
): Promise<{ drawn: DrawnFile[] } | { wrong: string }> {
  const drawn: DrawnFile[] = [];
  const wrong: string[] = [];
  let together = 0;
  for (const name of new Set(rows))
    for (const fileState of states) {
      const file = fileOf(name, fileState);
      const text = await textOf(folder, name, fileState);
      const before = files.find(
        (one) => fileOf(one.name, one.fileState) === file,
      );
      if (text === undefined) {
        if (main && fileState === "main") wrong.push(`${file} is missing.`);
        continue;
      }
      if (text === before?.text) continue;
      const why = wrongWith(text);
      if (why) wrong.push(`${file} ${why}.`);
      together += Buffer.byteLength(text);
      drawn.push({
        name,
        fileState,
        text,
        ...(before?.before ? { before: before.before } : {}),
      });
    }
  if (together > mostTogether)
    wrong.push("The files are too large together. Make them simpler.");
  return wrong.length ? { wrong: wrong.join(" ") } : { drawn };
}
