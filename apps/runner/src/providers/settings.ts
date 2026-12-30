// The runner's own settings for each run. Nothing of the person or of the
// repository is to be loaded, and a tool starts no agents of its own.
import { mkdir, readdir, realpath, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { StartOptions, ToolKey } from "./types.ts";

const claudeTools = "Bash,Read,Edit,Write,Glob,Grep";
const claudeReplaced = ["--setting-sources", "--settings", "--mcp-config"];
// Not code_mode_host: without it the real model finds no way to run a command.
const codexOff = [
  "multi_agent",
  "hooks",
  "apps",
  "plugins",
  "goals",
  "shell_snapshot",
  "browser_use",
  "browser_use_external",
  "computer_use",
  "image_generation",
  "in_app_browser",
];
const codexConfig = [
  "project_doc_max_bytes=0",
  "skills.include_instructions=false",
  'web_search="disabled"',
];

/** The arguments the tool is started with, made from those the library gives. */
export function rewriteArgs(
  tool: ToolKey,
  args: string[],
  noTools?: boolean,
): string[] {
  if (
    noTools &&
    tool === "claude" &&
    !(args.length === 1 && args[0] === "--version")
  )
    return [
      ...rewriteArgs(tool, args).filter((arg) => !arg.startsWith("--tools")),
      "--tools=",
    ];
  if (tool === "claude") {
    if (args.length === 1 && args[0] === "--version") return args;
    const kept: string[] = [];
    for (let i = 0; i < args.length; i++) {
      const arg = args[i] as string;
      const name = arg.split("=")[0] as string;
      if (claudeReplaced.includes(name)) {
        if (!arg.includes("=")) i++;
      } else if (
        arg !== "--strict-mcp-config" &&
        arg !== "--disable-slash-commands"
      )
        kept.push(arg);
    }
    // A call that already offers no tools keeps it that way.
    const none = kept.includes("--tools=");
    const rest = kept.filter((arg, i) => {
      if (none) return true;
      const start = kept.findLastIndex((a, j) => j <= i && a.startsWith("-"));
      return !/^--tools(=|$)/.test(kept[start] ?? arg);
    });
    return [
      ...rest,
      ...(none ? [] : [`--tools=${claudeTools}`]),
      "--setting-sources=",
      "--strict-mcp-config",
      "--disable-slash-commands",
      "--settings",
      '{"disableAllHooks":true}',
    ];
  }
  if (tool === "codex" && args[0] === "app-server") {
    const kept = args.filter((arg, i) => {
      const off = (value = "") => codexOff.includes(value);
      return !(
        (arg === "--enable" && off(args[i + 1])) ||
        (args[i - 1] === "--enable" && off(arg))
      );
    });
    return [
      ...kept,
      ...codexOff.flatMap((feature) => ["--disable", feature]),
      ...codexConfig.flatMap((line) => ["-c", line]),
    ];
  }
  return args;
}

const allowed = ["PATH", "USER", "LOGNAME", "SHELL", "LANG", "LC_ALL", "TERM"];
const allowedPrefix =
  /^(PASEO_|CLAUDE_CODE_|CLAUDE_AGENT_SDK_|CODEX_|OPENCODE_)/;
const secret = /TOKEN|API_KEY|SECRET/;

/**
 * The folders inside a run's home where the tools look for their own things.
 * No CLAUDE_CONFIG_DIR: with it Claude Code looks for its sign-in elsewhere.
 */
export function homeEnv(home: string): Record<string, string> {
  return {
    HOME: home,
    XDG_CONFIG_HOME: join(home, ".config"),
    XDG_DATA_HOME: join(home, ".local/share"),
    XDG_STATE_HOME: join(home, ".local/state"),
    XDG_CACHE_HOME: join(home, ".cache"),
    CODEX_HOME: join(home, ".codex"),
  };
}

/** The environment of a tool: a list of what may pass, never all of it. */
export function toolEnv(
  tool: ToolKey,
  from: NodeJS.ProcessEnv,
  home: string,
): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [name, value] of Object.entries(from)) {
    if (value === undefined || secret.test(name)) continue;
    if (allowed.includes(name) || allowedPrefix.test(name)) env[name] = value;
  }
  delete env.PASEO_HOME;
  const own: Record<ToolKey, Record<string, string>> = {
    claude: {
      CLAUDE_CODE_TMPDIR: join(home, "tmp"),
      CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
      DISABLE_AUTOUPDATER: "1",
    },
    codex: {},
    opencode: {
      OPENCODE_DISABLE_PROJECT_CONFIG: "1",
      OPENCODE_CONFIG_PROJECT_DISABLE: "1",
      OPENCODE_DISABLE_CLAUDE_CODE: "1",
      OPENCODE_DISABLE_AUTOUPDATE: "1",
    },
  };
  return { ...env, ...homeEnv(home), TMPDIR: join(home, "tmp"), ...own[tool] };
}

/** Writes what a tool reads into the run's home, which must be new. */
export async function prepareHome(
  tool: ToolKey,
  home: string,
  folder: string,
  { noTools, reads = [] }: Pick<StartOptions, "noTools" | "reads"> = {},
): Promise<void> {
  await mkdir(home, { recursive: true, mode: 0o700 });
  if ((await readdir(home)).length > 0)
    throw new Error("The home for a run must be new and empty.");
  await mkdir(join(home, "tmp"));
  const env = homeEnv(home);
  await mkdir(join(home, ".claude"));
  await mkdir(env.CODEX_HOME as string);
  if (tool === "codex") {
    // Without this Codex comes to trust the folder and reads its settings.
    const folders = new Set([folder, await realpath(folder)]);
    const projects = [...folders].map(
      (path) =>
        `[projects.${JSON.stringify(path)}]\ntrust_level = "untrusted"\n`,
    );
    await writeFile(
      join(env.CODEX_HOME as string, "config.toml"),
      `${codexConfig.filter((line) => !line.startsWith("skills.")).join("\n")}

[skills]
include_instructions = false

[features]
${codexOff.map((feature) => `${feature} = false`).join("\n")}

${projects.join("\n")}`,
    );
  }
  if (tool === "opencode") {
    const dir = join(env.XDG_CONFIG_HOME as string, "opencode");
    await mkdir(dir, { recursive: true });
    const deny = [
      "subagent",
      "task",
      "skill",
      "websearch",
      "webfetch",
      "question",
      ...(noTools ? ["bash", "edit", "read", "glob", "grep", "list"] : []),
    ];
    // Keeps the tool's own file tools inside its folder, and what it may read
    // beside it. Writing there is stopped by the closed space. The last rule
    // that fits counts.
    const beside = await Promise.all(
      reads.map(async (path) => [path, await realpath(path)]),
    );
    const outside = {
      "*": "deny",
      ...Object.fromEntries(
        beside.flat().flatMap((path) => [
          [path, "allow"],
          [join(path, "*"), "allow"],
        ]),
      ),
    };
    await writeFile(
      join(dir, "opencode.json"),
      JSON.stringify({
        autoupdate: false,
        share: "disabled",
        permission: {
          // By itself it asks a person about these two, and nobody is there.
          // Which files stay closed is up to the closed space.
          read: "allow",
          doom_loop: "deny",
          ...Object.fromEntries(deny.map((name) => [name, "deny"])),
          external_directory: outside,
        },
        tools: { subagent: false, skill: false },
      }),
    );
  }
}
