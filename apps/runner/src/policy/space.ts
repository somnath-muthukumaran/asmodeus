// Puts the guard into the folder of a run. The space may read it and never
// change it.
import { chmod, copyFile, mkdir, writeFile } from "node:fs/promises";
import { dirname, extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Rules } from "./rules.ts";

export interface GuardRules extends Rules {
  /** The tool asks before it acts, and the runner answers it. */
  toolAsks: boolean;
}

export interface Guard {
  /** Everything of the guard is in here. */
  folder: string;
  /** Goes first on the path of every command. */
  bin: string;
  /** Looks at the line of a shell of the tool, and then starts the shell. */
  line: string;
  /** The program that runs it, which the space has to reach. */
  node: string;
}

// Names that stand for more than one program, and those that start others.
const always = [
  "git",
  "npm",
  "pnpm",
  "yarn",
  "bun",
  "npx",
  "bunx",
  "pip",
  "pip3",
  "go",
  "cargo",
  "prisma",
  "curl",
  "wget",
  "vercel",
  "netlify",
  "fly",
  "flyctl",
  "firebase",
  "wrangler",
  "serverless",
];
// Never in front of these: the guard itself needs them.
const never = new Set([
  "sh",
  "bash",
  "zsh",
  "dash",
  "node",
  "env",
  "exec",
  "cd",
]);

const quoted = (text: string) => `'${text.replaceAll("'", `'\\''`)}'`;

export async function writeGuard(
  dir: string,
  given: GuardRules,
  port: number,
): Promise<Guard> {
  const folder = join(dir, "guard");
  const bin = join(folder, "bin");
  await mkdir(bin, { recursive: true });
  const own = fileURLToPath(import.meta.url);
  const ext = extname(own);
  for (const name of ["shell", "rules", "guard"])
    await copyFile(join(dirname(own), name + ext), join(folder, name + ext));
  await writeFile(join(folder, "package.json"), '{"type":"module"}\n');
  const { toolAsks, ...rules } = given;
  await writeFile(
    join(folder, "rules.json"),
    JSON.stringify({ rules, port, toolAsks }),
  );

  const node = process.execPath;
  const guard = `${quoted(node)} ${quoted(join(folder, `guard${ext}`))}`;
  const script = async (path: string, text: string) => {
    await writeFile(path, `#!/bin/sh\n${text}\n`);
    await chmod(path, 0o500);
  };
  const named = [...rules.commands.never, ...rules.commands.ask].map(
    (rule) => rule.trim().split(/\s+/)[0] as string,
  );
  for (const name of new Set([...always, ...named]))
    if (/^[\w][\w.+-]*$/.test(name) && !never.has(name) && name !== "deploy")
      await script(join(bin, name), `exec ${guard} command ${name} "$@"`);
  const line = join(folder, "line");
  await script(line, `${guard} line "$@" || exit 126\nexec "$@"`);
  return { folder, bin, line, node };
}
