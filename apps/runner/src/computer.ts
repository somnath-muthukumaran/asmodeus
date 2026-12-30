// Where the languages of this computer are. The tools of the person are asked
// themselves, from a neutral folder, and never a program of a repository.
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { realpath } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { delimiter, dirname, join, relative } from "node:path";

export interface Tool {
  version: string;
  /** Has a bin folder that the closed space has to read and search. */
  folder?: string;
}

export type ToolName =
  | "node"
  | "python"
  | "go"
  | "rust"
  | "java"
  | "ruby"
  | "php"
  | "composer"
  | "elixir"
  | "dotnet"
  | "swift"
  | "docker";
export type Computer = Partial<Record<ToolName, Tool>>;

const usual = (home: string) => [
  join(home, ".local/bin"),
  join(home, ".cargo/bin"),
  "/opt/homebrew/bin",
  "/usr/local/go/bin",
  "/usr/local/bin",
  "/usr/bin",
];

/** The folder of a Node that has npm, which the one of this program may not. */
export async function nodeFolder(env = process.env): Promise<string> {
  const home = env.HOME ?? homedir();
  const all = [...(env.PATH ?? "").split(delimiter), ...usual(home)];
  for (const folder of all)
    if (existsSync(join(folder, "npm")) && existsSync(join(folder, "node")))
      return dirname(await realpath(folder));
  return dirname(dirname(process.execPath));
}

/**
 * A folder that the space may read holds one language and nothing of the
 * person beside it.
 */
export function narrow(folder: string, home: string) {
  if (folder === "/" || `${home}/`.startsWith(`${folder}/`)) return false;
  const below = relative(home, folder);
  return below.startsWith("..") || below.split("/").length >= 3;
}

export async function readComputer(
  env: NodeJS.ProcessEnv = process.env,
  cwd = tmpdir(),
): Promise<Computer> {
  const home = env.HOME ?? homedir();
  const path = [...(env.PATH ?? "").split(delimiter), ...usual(home)];
  const find = (name: string) =>
    path.map((folder) => join(folder, name)).find((one) => existsSync(one));
  /** What a program says, or nothing when it does not work. */
  const ask = (program: string | undefined, args: string[]) =>
    new Promise<string | undefined>((done) => {
      if (!program) return done(undefined);
      execFile(
        program,
        args,
        { cwd, env: { ...env, GOTOOLCHAIN: "local" }, timeout: 15_000 },
        (error, out, more) => done(error ? undefined : `${out}${more}`.trim()),
      );
    });
  const number = (text: string | undefined) =>
    /\d+(\.\d+)+|\d+/.exec(text ?? "")?.[0];
  const tool = (version?: string, folder?: string): Tool | undefined =>
    version
      ? {
          version,
          ...(folder &&
          narrow(folder, home) &&
          // The system and Homebrew are read and searched as they are.
          folder !== "/usr" &&
          folder !== "/opt/homebrew"
            ? { folder }
            : {}),
        }
      : undefined;

  const node = async () => {
    const folder = await nodeFolder(env);
    return tool(
      number(await ask(join(folder, "bin/node"), ["--version"])),
      folder,
    );
  };
  const python = async () => {
    // A newer one of Homebrew before the old one of the system.
    for (const minor of [14, 13, 12, 11, 10]) {
      const folder = `/opt/homebrew/opt/python@3.${minor}/libexec`;
      if (existsSync(join(folder, "bin/python3")))
        return tool(`3.${minor}`, folder);
    }
    const said = await ask(find("python3"), [
      "-c",
      "import sys;print(sys.version.split()[0]);print(sys.base_prefix)",
    ]);
    const [version, prefix] = said?.split("\n") ?? [];
    // The one of macOS lies with the developer tools, which are read already.
    const own =
      prefix && !/^\/(Applications|Library\/Developer)\//.test(prefix);
    return tool(version, own ? prefix : undefined);
  };
  const go = async () => {
    const said = await ask(find("go"), ["env", "GOVERSION", "GOROOT"]);
    const [version, root] = said?.split("\n") ?? [];
    return tool(number(version), root);
  };
  const rust = async () => {
    const program = find("rustc");
    const root = await ask(program, ["--print", "sysroot"]);
    return tool(number(await ask(program, ["--version"])), root);
  };
  const java = async () => {
    const homes = [
      env.JAVA_HOME,
      await ask(
        existsSync("/usr/libexec/java_home")
          ? "/usr/libexec/java_home"
          : undefined,
        [],
      ),
      ...["", "@25", "@21", "@17"].map(
        (v) =>
          `/opt/homebrew/opt/openjdk${v}/libexec/openjdk.jdk/Contents/Home`,
      ),
      "/usr/lib/jvm/default-java",
    ];
    for (const folder of homes) {
      if (!folder || !existsSync(join(folder, "bin/java"))) continue;
      const version = number(await ask(join(folder, "bin/java"), ["-version"]));
      if (version) return tool(version, folder);
    }
    return undefined;
  };
  const ruby = async () => {
    const brewed = "/opt/homebrew/opt/ruby/bin/ruby";
    const said = await ask(existsSync(brewed) ? brewed : find("ruby"), [
      "-e",
      'puts RUBY_VERSION, RbConfig::CONFIG["prefix"]',
    ]);
    const [version, prefix] = said?.split("\n") ?? [];
    if (prefix?.startsWith("/System/")) return tool(version);
    return tool(
      version,
      existsSync(brewed) ? dirname(dirname(brewed)) : prefix,
    );
  };
  const plain = async (name: string, args = ["--version"]) =>
    tool(number(await ask(find(name), args)));

  const all: [ToolName, Promise<Tool | undefined>][] = [
    ["node", node()],
    ["python", python()],
    ["go", go()],
    ["rust", rust()],
    ["java", java()],
    ["ruby", ruby()],
    ["php", plain("php")],
    ["composer", plain("composer")],
    ["elixir", plain("elixir")],
    ["dotnet", plain("dotnet")],
    ["swift", plain("swift")],
    ["docker", plain("docker")],
  ];
  const found: Computer = {};
  for (const [name, one] of all) {
    const is = await one;
    if (is) found[name] = is;
  }
  return found;
}

/** The folders of the languages that the closed space needs. */
export const foldersOf = (computer: Computer) => [
  ...new Set(
    Object.values(computer).flatMap((one) => (one.folder ? [one.folder] : [])),
  ),
];
