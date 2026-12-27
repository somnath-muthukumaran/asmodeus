// The three tools: what they are called, what they can, where they are and
// whether the person is signed in.
import { constants } from "node:fs";
import { access, readdir, readFile, realpath, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, delimiter, dirname, join } from "node:path";
import { ask } from "./processes.ts";
import type { Abilities, ToolKey } from "./types.ts";

const data: {
  providers: { key: ToolKey; name: string; by: string; command: string }[];
} = JSON.parse(
  await readFile(
    new URL(
      "../../../../packages/contracts/defaults/providers.json",
      import.meta.url,
    ),
    "utf8",
  ),
);

export const toolKeys: ToolKey[] = ["claude", "codex", "opencode"];

export function toolInfo(tool: ToolKey) {
  const found = data.providers.find((provider) => provider.key === tool);
  if (!found) throw new Error(`Unknown tool ${tool}.`);
  const { key, name, by, command } = found;
  return { key, name, by, command };
}

export const installSteps: Record<ToolKey, string[]> = {
  claude: ["curl -fsSL https://claude.ai/install.sh | bash"],
  codex: ["npm install -g @openai/codex"],
  opencode: ["curl -fsSL https://opencode.ai/install | bash"],
};

export const signInCommands: Record<ToolKey, string> = {
  claude: "claude auth login",
  codex: "codex login",
  opencode: "opencode auth login",
};

const common = {
  asksBeforeActing: true,
  reportsDollars: true,
  // The tools count it, the library does not pass it on.
  reportsCacheWrite: false,
  showsAnsweringModel: false,
  planWindows: "five_hours_and_week",
  ownServerPerRun: false,
} satisfies Abilities;

export const abilities: Record<ToolKey, Abilities> = {
  claude: common,
  codex: { ...common, reportsDollars: false },
  opencode: {
    ...common,
    asksBeforeActing: false,
    planWindows: "other",
    ownServerPerRun: true,
  },
};

const usualFolders = [
  ".local/bin",
  ".claude/local",
  ".codex/packages/standalone/current/bin",
  ".opencode/bin",
  ".npm-global/bin",
  ".bun/bin",
];

/**
 * Codex from npm is a script that needs Node and starts the real program, which
 * lies in a package of its own. We start that one directly.
 */
async function behindScript(path: string): Promise<string> {
  if (basename(path) !== "codex.js") return path;
  const own = dirname(dirname(path));
  const name = `codex-${process.platform}-${process.arch}`;
  for (const vendor of [
    join(own, "node_modules/@openai", name, "vendor"),
    join(dirname(own), name, "vendor"),
    join(own, "vendor"),
  ]) {
    for (const system of await readdir(vendor).catch(() => [])) {
      const program = join(vendor, system, "bin/codex");
      try {
        await access(program, constants.X_OK);
        return await realpath(program);
      } catch {}
    }
  }
  return path;
}

/** The tool's program, with links followed, or nothing. */
export async function findTool(
  tool: ToolKey,
  env: NodeJS.ProcessEnv,
  system = ["/opt/homebrew/bin", "/usr/local/bin"],
): Promise<string | undefined> {
  const home = env.HOME;
  const folders = [
    ...(env.PATH ?? "").split(delimiter).filter(Boolean),
    ...(home ? usualFolders.map((folder) => join(home, folder)) : []),
    ...system,
  ];
  for (const folder of folders) {
    const path = join(folder, toolInfo(tool).command);
    try {
      await access(path, constants.X_OK);
      if ((await stat(path)).isFile())
        return await behindScript(await realpath(path));
    } catch {}
  }
  return undefined;
}

/** The programs a tool must be able to start, with links followed. */
export async function toolPrograms(
  tool: ToolKey,
  path: string,
): Promise<string[]> {
  const main = await realpath(path);
  if (tool === "claude") {
    // On a Mac it goes on as the program of a bundle that lies beside it.
    const bundles = join(dirname(main), "bundles");
    const names = await readdir(bundles).catch(() => []);
    const inner = names
      .filter((name) => name.startsWith(`${basename(main)}@`))
      .map((name) => join(bundles, name, "claude.app/Contents/MacOS/claude"));
    return [main, ...inner];
  }
  if (tool !== "codex") return [main];
  // Codex runs commands through a program that lies beside it.
  try {
    return [main, await realpath(join(dirname(main), "codex-code-mode-host"))];
  } catch {
    return [main];
  }
}

// What a tool needs to answer about itself. No key of the environment passes.
const forAsking =
  /^(HOME|PATH|USER|LOGNAME|SHELL|LANG|LC_ALL|TERM|TMPDIR|XDG_\w+|CODEX_HOME|CLAUDE_CONFIG_DIR|(HTTPS?|NO)_PROXY|(https?|no)_proxy)$/;

export const askingEnv = (env: NodeJS.ProcessEnv) =>
  Object.fromEntries(
    Object.entries(env).filter(([name]) => forAsking.test(name)),
  );

export interface Asking {
  env: NodeJS.ProcessEnv;
  /** Time limit in milliseconds. */
  limit: number;
}

const askTool = (path: string, args: string[], { env, limit }: Asking) =>
  ask(path, args, { env: askingEnv(env), cwd: tmpdir(), limit });

export async function toolVersion(
  tool: ToolKey,
  path: string,
  asking: Asking,
): Promise<string> {
  const { code, output } = await askTool(path, ["--version"], asking);
  const call = `${toolInfo(tool).command} --version`;
  if (code === null) throw new Error(`\`${call}\` did not answer.`);
  if (code !== 0)
    throw new Error(`\`${call}\` ended with code ${String(code)}.`);
  const version = /\d+\.\d+\.\d+[\w.+-]*/.exec(output)?.[0];
  if (!version) throw new Error(`\`${call}\` named no version.`);
  return version;
}

const statusArgs: Record<ToolKey, string[]> = {
  claude: ["auth", "status"],
  codex: ["login", "status"],
  // On its own: no service of OpenCode is started or left behind.
  opencode: ["auth", "list", "--standalone", "--format", "json"],
};

/**
 * Asks the tool itself. Only yes or no leaves this function: what the tool
 * prints can name the person's account.
 */
export async function signedIn(
  tool: ToolKey,
  path: string,
  asking: Asking,
): Promise<boolean> {
  const { code, output } = await askTool(path, statusArgs[tool], asking);
  const failed = () =>
    new Error(`\`${toolInfo(tool).command}\` could not say who is signed in.`);
  if (code === null) throw failed();
  // Claude Code and Codex end with 1 when nobody is signed in.
  if (code !== 0 && code !== 1) throw failed();
  if (tool === "codex") return code === 0;
  try {
    const answer = JSON.parse(output.slice(Math.max(output.search(/[[{]/), 0)));
    if (tool === "claude") return answer.loggedIn === true;
    // Signed in means an account. The free models need none.
    return (answer as { connections?: unknown[] }[]).some(
      (entry) => (entry.connections?.length ?? 0) > 0,
    );
  } catch {
    // The parser's message would quote the output.
    throw failed();
  }
}
