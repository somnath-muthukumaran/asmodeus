// The three lists of commands: never wins over ask, ask wins over run. This file
// is also copied into closed spaces, so it needs nothing but Node.
import { createHash } from "node:crypto";
import {
  type Dirent,
  existsSync,
  readdirSync,
  readFileSync,
  realpathSync,
  statSync,
} from "node:fs";
import { basename, join, resolve, sep } from "node:path";
import { type Command, parse, quoted, unknown } from "./shell.ts";

export interface Wish {
  kind: "command" | "address" | "package" | "file";
  what: string;
}

export interface Rules {
  commands: { run: string[]; ask: string[]; never: string[] };
  mode: "ask_first" | "plan_only" | "auto";
  internet: "none" | "registry" | "any";
  /** The package manager is off: nothing new comes in, also not after a yes. */
  noNewPackages?: boolean;
  /** The folder of the repository. Only files in there are read. */
  root: string;
  /** What the start commit names, as "npm:name" or "pypi:name". */
  packages: string[];
  allowed: Wish[];
  refused: Wish[];
  /** What cannot be read is let through: the tool itself asks about it. */
  lenient?: boolean;
  /** The agent hands in a text and nothing else. No person is asked about a line that cannot be read. */
  textOnly?: boolean;
}

export type Ecosystem = "npm" | "pypi" | "go" | "cargo";

export type Verdict =
  | { verdict: "run" }
  /** `what` is on the never list. */
  | { verdict: "never"; what: string }
  /** A person has said no to this. */
  | { verdict: "no"; what: string }
  /** It cannot be read, and this agent does not need it. */
  | { verdict: "unread"; what: string }
  | { verdict: "ask"; wish: Wish; ecosystem?: Ecosystem; unclear?: boolean };

/** The same words for two files that ask in a different way. */
export const sameWish = (a: Wish, b: Wish) =>
  a.kind === b.kind && a.what === b.what;

/** Short enough for a card. A yes for a long line counts for no other one. */
function short(text: string): string {
  if (text.length <= 500) return text;
  const sum = createHash("sha256").update(text).digest("hex").slice(0, 16);
  return `${text.slice(0, 470)}… (${sum})`;
}

interface Found {
  never?: string;
  asks: Extract<Verdict, { verdict: "ask" }>[];
  rules: Rules;
  /** Scripts that are being read, so that none is read twice. */
  seen: Set<string>;
}

/** The text of a file inside the folder, and of nothing else. */
function read(found: Found, path: string): string | undefined {
  try {
    const real = realpathSync(path);
    const root = realpathSync(found.rules.root);
    if (!real.startsWith(root + sep)) return undefined;
    const about = statSync(real);
    if (!about.isFile() || about.size > 500_000) return undefined;
    return readFileSync(real, "utf8");
  } catch {
    return undefined;
  }
}

function unclear(found: Found, what: string) {
  found.asks.push({
    verdict: "ask",
    wish: {
      kind: "command",
      what: short(what.replaceAll(unknown, "$…")),
    },
    unclear: true,
  });
}

const flagsOf = (args: string[]) => {
  const long: string[] = [];
  const short = new Set<string>();
  for (const arg of args) {
    if (arg === "--") break;
    if (arg.startsWith("--")) long.push(arg.split("=")[0] as string);
    else if (arg.startsWith("-") && arg.length > 1)
      for (const c of arg.slice(1)) short.add(c);
  }
  return { long, short };
};

const takesValue = new Set([
  "-C",
  "-c",
  "--git-dir",
  "--work-tree",
  "--prefix",
  "--namespace",
]);

/** The words that are no flags, without the values of the common ones. */
function plain(args: string[]): string[] {
  const all: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i] as string;
    if (takesValue.has(arg)) i++;
    else if (!arg.startsWith("-") || arg === "-") all.push(arg);
  }
  return all;
}

const root = (word: string) => (/^\/+(\*|\.)?$/.test(word) ? "/" : word);

function has(
  name: string,
  args: string[],
  given: ReturnType<typeof flagsOf>,
  flag: string,
): boolean {
  if (flag.startsWith("--")) {
    if (
      given.long.some(
        (one) =>
          one === flag ||
          one.startsWith(`${flag}-`) ||
          // Git takes the start of a long flag for the whole one.
          (one.length >= 5 && flag.startsWith(one)),
      )
    )
      return true;
    if (flag === "--force")
      return (
        given.short.has("f") ||
        (name === "git" &&
          (given.long.includes("--mirror") || args.some((a) => /^\+./.test(a))))
      );
    return false;
  }
  return [...flag.slice(1)].every(
    (c) =>
      given.short.has(c) ||
      (c === "f" && given.long.includes("--force")) ||
      ((c === "r" || c === "R") &&
        (given.short.has("r") ||
          given.short.has("R") ||
          given.long.includes("--recursive"))),
  );
}

/** Whether the words of a command are what a rule names. */
export function matches(rule: string, argv: string[]): boolean {
  const [program, ...wanted] = rule.trim().split(/\s+/);
  const name = basename(argv[0] ?? "");
  const args = argv.slice(1);
  // Not a command: said as a person says it.
  if (rule.trim().toLowerCase() === "deploy to production") {
    if (["git", "grep", "rg", "echo", "printf", "cat", "ls"].includes(name))
      return false;
    // The program, or the script or part of it that is named first.
    return (
      [name, ...plain(args).slice(0, 2)].some((w) =>
        /(^|[\W_])(deploy|publish|vercel|netlify)($|[\W_])/i.test(basename(w)),
      ) &&
      argv.some((w) => /(^|[\W_])prod(uction)?($|[\W_])/i.test(basename(w)))
    );
  }
  // A new package is found by looking, not by its words.
  if (name !== program || rule.includes("<new package>")) return false;
  const given = flagsOf(args);
  const words = plain(args).map(root);
  let at = 0;
  for (const [i, one] of wanted.entries()) {
    if (one.startsWith("-")) {
      if (!has(name, args, given, one)) return false;
      continue;
    }
    if (one.startsWith("<")) continue;
    // The first word is the one that says what the program does.
    const found = words.indexOf(root(one), at);
    if (found < 0 || (i === 0 && found > 0)) return false;
    at = found + 1;
  }
  return true;
}

const depth = 8;

function line(found: Found, text: string, cwd: string, level: number): string {
  if (level > depth) {
    unclear(found, text);
    return cwd;
  }
  const parsed = parse(text);
  if (parsed.broken) unclear(found, text);
  let at = cwd;
  for (const command of parsed.commands) {
    const [name, to] = command.words;
    if (name === "cd" || name === "pushd") {
      if (to && !to.includes(unknown)) at = resolve(at, to);
    } else start(found, command, at, level, text);
  }
  return at;
}

/** Skips the flags of a program that only starts another one. */
function after(
  words: string[],
  values: string[] = [],
  also?: (word: string) => boolean,
): string[] {
  let i = 1;
  for (; i < words.length; i++) {
    const word = words[i] as string;
    if (word === "--") return words.slice(i + 1);
    if (values.includes(word)) i++;
    else if (!(word.startsWith("-") || also?.(word))) break;
  }
  return words.slice(i);
}

const shells = new Set(["sh", "bash", "zsh", "dash", "ash", "ksh"]);

function shell(
  found: Found,
  command: Command,
  cwd: string,
  level: number,
  whole: string,
) {
  const { words } = command;
  let code = false;
  let i = 1;
  for (; i < words.length; i++) {
    const word = words[i] as string;
    if (word === "-o" || word === "+o" || word === "-O") i++;
    else if (/^-[A-Za-z]+$/.test(word)) code ||= word.includes("c");
    else if (!(word.startsWith("-") || word.startsWith("+"))) break;
  }
  const given = words[i];
  if (code) {
    if (given === undefined) return;
    if (given.includes(unknown)) unclear(found, whole);
    line(found, given, cwd, level + 1);
  } else if (given !== undefined) {
    if (given.includes(unknown)) return unclear(found, whole);
    script(found, resolve(cwd, given), cwd, level, true);
  } else if (command.input !== undefined)
    line(found, command.input, cwd, level + 1);
  // What it will run is only known when it runs.
  else if (command.piped || command.fromFile) unclear(found, whole);
}

/** A file that is run. Only a script of a shell can be read for what it starts. */
function script(
  found: Found,
  path: string,
  cwd: string,
  level: number,
  asShell: boolean,
) {
  if (found.seen.has(path)) return;
  const text = read(found, path);
  if (text === undefined || text.includes("\0")) return;
  const first = text.split("\n", 1)[0] ?? "";
  if (
    !asShell &&
    first.startsWith("#!") &&
    !/[/ ](ba|z|da|k)?sh(\s|$)/.test(first)
  )
    return;
  found.seen.add(path);
  line(found, text, cwd, level + 1);
  found.seen.delete(path);
}

interface Manifest {
  scripts?: Record<string, string>;
  [key: string]: unknown;
}

function manifest(found: Found, folder: string): Manifest | undefined {
  try {
    return JSON.parse(read(found, join(folder, "package.json")) ?? "");
  } catch {
    return undefined;
  }
}

/** The package.json files below a folder, not those of installed packages. */
export function manifests(folder: string, level = 0): string[] {
  let entries: Dirent[];
  try {
    entries = readdirSync(folder, { withFileTypes: true });
  } catch {
    return [];
  }
  return entries.flatMap((one) => {
    if (one.name === "package.json" && one.isFile()) return [folder];
    const deeper =
      one.isDirectory() &&
      one.name !== "node_modules" &&
      !one.name.startsWith(".");
    return deeper && level < 4
      ? manifests(join(folder, one.name), level + 1)
      : [];
  });
}

const managers = new Set(["npm", "pnpm", "yarn", "bun"]);
const installs = new Set([
  "install",
  "i",
  "add",
  "in",
  "isntall",
  "update",
  "up",
  "upgrade",
  "ci",
]);
const fetches = new Set(["exec", "x", "dlx"]);
const builtIn = new Set([
  ...installs,
  ...fetches,
  "remove",
  "uninstall",
  "rm",
  "init",
  "create",
  "config",
  "view",
  "info",
  "ls",
  "list",
  "outdated",
  "audit",
  "publish",
  "login",
  "link",
  "pack",
  "why",
  "cache",
]);

function ask(found: Found, ecosystem: Ecosystem, name: string, asked: string) {
  if (found.rules.packages.includes(`${ecosystem}:${name}`)) return;
  // A person answers for one version. A range or a word such as “latest” is
  // asked about like no version at all.
  const version = /^v?\d+\.\d+\.\d+/.test(asked) ? asked : "";
  const what = version ? `${name}@${version}` : name;
  if (found.rules.noNewPackages) {
    found.never ??= what;
    return;
  }
  // A yes is for one version. Without a number the same one is meant.
  const same = (w: Wish) =>
    w.kind === "package" &&
    (w.what === what || (!version && w.what.startsWith(`${name}@`)));
  if (found.rules.allowed.some(same)) return;
  const no = found.rules.refused.find(same);
  found.asks.push({
    verdict: "ask",
    ecosystem,
    wish: no ?? { kind: "package", what },
  });
}

/** "name@1.2.3", "@scope/name", "alias@npm:name@1", a folder or an address. */
function npmSpec(found: Found, spec: string) {
  if (spec.includes(unknown)) return unclear(found, spec);
  if (/^(\.|\/|file:|link:|workspace:)/.test(spec)) return;
  const alias = /^(?:@?[^@]+)@npm:(.+)$/.exec(spec)?.[1];
  if (alias) return npmSpec(found, alias);
  const match = /^(@[\w.~-]+\/[\w.~-]+|[\w.~-]+)(?:@(.*))?$/.exec(spec);
  // Anything else comes from an address, not from a registry.
  if (!match) return ask(found, "npm", spec, "");
  ask(found, "npm", match[1] as string, match[2] ?? "");
}

const dependencies = [
  "dependencies",
  "devDependencies",
  "optionalDependencies",
  "peerDependencies",
];

/** What the manifests in the folder name now and did not name at the start. */
function written(found: Found, folder: string) {
  for (const at of manifests(folder)) {
    const file = manifest(found, at);
    for (const part of dependencies)
      for (const [name, version] of Object.entries(
        (file?.[part] as Record<string, string>) ?? {},
      )) {
        const text = String(version);
        if (/^(workspace|file|link|portal):/.test(text)) continue;
        const alias = /^npm:(.+)$/.exec(text)?.[1];
        if (alias) npmSpec(found, alias);
        else
          ask(
            found,
            "npm",
            name,
            /^v?\d+\.\d+\.\d+[\w.+-]*$/.test(text) ? text : "",
          );
      }
  }
}

function runScript(
  found: Found,
  folders: string[],
  name: string,
  extra: string[],
  level: number,
) {
  for (const folder of folders) {
    const scripts = manifest(found, folder)?.scripts ?? {};
    if (typeof scripts[name] !== "string") continue;
    const key = `${folder}:${name}`;
    if (found.seen.has(key)) continue;
    found.seen.add(key);
    const more = extra.map((word) => ` ${quoted(word)}`).join("");
    for (const text of [
      scripts[`pre${name}`],
      `${scripts[name]}${more}`,
      scripts[`post${name}`],
    ])
      if (text) line(found, text, folder, level + 1);
    found.seen.delete(key);
  }
}

function manager(found: Found, words: string[], cwd: string, level: number) {
  const name = basename(words[0] as string);
  let folder = cwd;
  let everywhere = false;
  const rest: string[] = [];
  const extra: string[] = [];
  for (let i = 1; i < words.length; i++) {
    const word = words[i] as string;
    if (word === "--") {
      extra.push(...words.slice(i + 1));
      break;
    }
    if (
      word === "--prefix" ||
      word === "-C" ||
      word === "--dir" ||
      word === "--cwd"
    ) {
      const to = words[++i] ?? "";
      if (!to.includes(unknown)) folder = resolve(cwd, to);
    } else if (/^(-w|--workspace|--filter|-F)$/.test(word)) {
      everywhere = true;
      i++;
    } else if (
      /^(-r|--recursive|--workspaces|--filter=|--workspace=)/.test(word)
    )
      everywhere = true;
    else if (!word.startsWith("-") || rest.length > 1) rest.push(word);
  }
  const [verb = name === "yarn" || name === "bun" ? "install" : "", ...args] =
    rest;
  // A word that is no verb of its own is the name of a script.
  if (verb === "workspace" || verb === "workspaces") everywhere = true;
  const folders = everywhere ? manifests(found.rules.root) : [folder];
  if (verb === "run" || verb === "run-script") {
    const [script, ...more] = args;
    if (script?.includes(unknown)) unclear(found, words.join(" "));
    else if (script)
      runScript(found, folders, script, [...more, ...extra], level);
  } else if (["test", "t", "tst", "start", "stop", "restart"].includes(verb)) {
    runScript(
      found,
      folders,
      /^t/.test(verb) ? "test" : verb,
      [...args, ...extra],
      level,
    );
  } else if (
    fetches.has(verb) ||
    (name === "npm" && (verb === "create" || verb === "init") && args[0])
  ) {
    const inside = [...args, ...extra].filter(
      (word, i) => i > 0 || word !== "--",
    );
    if (verb === "create" || verb === "init")
      npmSpec(found, `create-${args[0]}`);
    else fetched(found, inside, folder, level, verb === "dlx");
  } else if (installs.has(verb)) {
    const named = [...args, ...extra].filter((word) => !word.startsWith("-"));
    if (verb !== "ci")
      for (const spec of named)
        if (!/^(update|up|upgrade)$/.test(verb)) npmSpec(found, spec);
    if (named.length === 0 || verb === "ci") written(found, found.rules.root);
  } else if (verb === "workspace") {
    manager(found, [name, ...args.slice(1), ...extra], folder, level + 1);
    // Without a verb, as in “pnpm -v”, nothing is started.
  } else if (verb && !builtIn.has(verb) && name !== "npm") {
    if (folders.some((one) => manifest(found, one)?.scripts?.[verb]))
      runScript(found, folders, verb, [...args, ...extra], level);
    // It may also be a program of an installed package.
    else
      start(
        found,
        { words: [verb, ...args, ...extra], piped: false },
        folder,
        level + 1,
        verb,
      );
  }
}

/** npx and its like: a program that may first be fetched from the registry. */
function fetched(
  found: Found,
  words: string[],
  cwd: string,
  level: number,
  always = false,
) {
  const [first] = words;
  if (first === undefined) return;
  if (first === "-c" || first === "--call") {
    line(found, words[1] ?? "", cwd, level + 1);
    return;
  }
  const installed =
    !always && existsSync(join(found.rules.root, "node_modules/.bin", first));
  if (!installed) npmSpec(found, first);
  const program = first.replace(/(.)@[^@/]*$/, "$1").replace(/^@[^/]+\//, "");
  start(
    found,
    { words: [program, ...words.slice(1)], piped: false },
    cwd,
    level + 1,
    first,
  );
}

const pinned = /^([\w.-]+)(?:\[[^\]]*\])?\s*(?:==\s*([\w.+!-]+))?/;

function otherPackages(
  found: Found,
  name: string,
  args: string[],
  cwd: string,
) {
  const [verb, ...rest] = args;
  if (/^pip3?$/.test(name) && verb === "install")
    for (let i = 0; i < rest.length; i++) {
      const word = rest[i] as string;
      if (word === "-r" || word === "--requirement") {
        for (const one of (
          read(found, resolve(cwd, rest[++i] ?? "")) ?? ""
        ).split("\n")) {
          const match = pinned.exec(one.trim());
          if (match)
            ask(
              found,
              "pypi",
              (match[1] as string).toLowerCase(),
              match[2] ?? "",
            );
        }
      } else if (
        word === "-e" ||
        word === "-c" ||
        word === "-t" ||
        word === "--target"
      )
        i++;
      else if (!word.startsWith("-") && !/^[./]/.test(word)) {
        const match = pinned.exec(word);
        if (word.includes(unknown) || !match) unclear(found, word);
        else
          ask(
            found,
            "pypi",
            (match[1] as string).toLowerCase(),
            match[2] ?? "",
          );
      }
    }
  const named = rest.filter((word) => !word.startsWith("-"));
  if (name === "go" && (verb === "get" || verb === "install"))
    for (const word of named) {
      const [module = "", version = ""] = word.split("@");
      if (/^[^./]+\.[^/]+\//.test(module)) {
        // A module can hold many packages.
        const known = found.rules.packages.some(
          (one) =>
            one.startsWith("go:") &&
            `${module}/`.startsWith(`${one.slice(3)}/`),
        );
        if (!known) ask(found, "go", module, version);
      }
    }
  if (name === "cargo" && (verb === "add" || verb === "install"))
    for (const word of named) {
      const [crate = "", version = ""] = word.split("@");
      ask(found, "cargo", crate, version);
    }
}

function address(found: Found, argv: string[]) {
  if (found.rules.internet !== "any") return;
  for (const word of argv.slice(1)) {
    const host = /^(?:https?|wss?):\/\/(?:[^@/]*@)?([\w.-]+)/i
      .exec(word)?.[1]
      ?.toLowerCase();
    if (!host || host === "localhost" || host === "127.0.0.1") continue;
    const wish: Wish = { kind: "address", what: host };
    if (!found.rules.allowed.some((one) => sameWish(one, wish)))
      found.asks.push({ verdict: "ask", wish });
  }
}

/** One program with its words, and whatever it starts in turn. */
function start(
  found: Found,
  command: Command,
  cwd: string,
  level: number,
  whole: string,
) {
  if (level > depth) return unclear(found, whole);
  const { words } = command;
  const given = words[0] as string;
  const name = basename(given);
  // A variable, a pattern or a list in place of the name of a program.
  if (
    !name ||
    name.includes(unknown) ||
    (/[*?{}]|\[./.test(name) && name !== "[[")
  )
    return unclear(found, whole);
  const argv = [name, ...words.slice(1)];
  const what = short(argv.join(" ").replaceAll(unknown, "$…"));
  const { commands, allowed } = found.rules;
  if (commands.never.some((rule) => matches(rule, argv))) found.never ??= what;
  else if (commands.ask.some((rule) => matches(rule, argv))) {
    const wish: Wish = { kind: "command", what };
    if (!allowed.some((one) => sameWish(one, wish)))
      found.asks.push({ verdict: "ask", wish });
  }
  const again = (rest: string[], more = false) => {
    if (rest.length === 0) return;
    const next = more ? [...rest, unknown] : rest;
    start(found, { ...command, words: next }, cwd, level + 1, whole);
  };
  const variables = (word: string) => /^[A-Za-z_]\w*=/.test(word);

  if (shells.has(name)) shell(found, command, cwd, level, whole);
  else if (name === "eval") {
    const text = words.slice(1).join(" ");
    if (text.includes(unknown)) unclear(found, whole);
    line(found, text, cwd, level + 1);
  } else if (name === "source" || name === ".") {
    const file = words[1];
    if (file && !file.includes(unknown))
      script(found, resolve(cwd, file), cwd, level, true);
  } else if (name === "env") {
    const at = words.indexOf("-S");
    if (at > 0) line(found, words.slice(at + 1).join(" "), cwd, level + 1);
    else again(after(words, ["-u", "--unset", "-C", "--chdir"], variables));
  } else if (name === "sudo" || name === "doas")
    again(
      after(words, ["-u", "-g", "-C", "-h", "-p", "-U", "-r", "-t"], variables),
    );
  else if (name === "command" || name === "builtin") {
    if (!words.some((w) => w === "-v" || w === "-V")) again(after(words));
  } else if (
    [
      "exec",
      "nohup",
      "setsid",
      "nocorrect",
      "noglob",
      "busybox",
      "unbuffer",
    ].includes(name)
  )
    again(after(words, ["-a"]));
  else if (name === "nice" || name === "ionice")
    again(after(words, ["-n", "-c", "-p"]));
  else if (name === "stdbuf") again(after(words, ["-i", "-o", "-e"]));
  else if (name === "timeout")
    again(after(words, ["-s", "--signal", "-k", "--kill-after"]).slice(1));
  else if (name === "xargs")
    // The rest of its words come from what it reads.
    again(
      after(words, [
        "-I",
        "-n",
        "-P",
        "-L",
        "-d",
        "-E",
        "-s",
        "-a",
        "--max-args",
        "--max-procs",
      ]),
      true,
    );
  else if (name === "find") {
    for (let i = 1; i < words.length; i++) {
      if (!/^-(exec|execdir|ok|okdir)$/.test(words[i] as string)) continue;
      const end = words.findIndex((w, j) => j > i && (w === ";" || w === "+"));
      again(words.slice(i + 1, end < 0 ? undefined : end));
    }
  } else if (name === "npx" || name === "bunx")
    fetched(found, after(words, ["-p", "--package"]), cwd, level);
  else if (name === "corepack") again(words.slice(1));
  else if (managers.has(name)) manager(found, words, cwd, level);
  else if (
    /^python[\d.]*$/.test(name) &&
    words[1] === "-m" &&
    words[2] === "pip"
  )
    again(["pip", ...words.slice(3)]);
  else if (name === "git" && words.some((w) => /^alias\./i.test(w)))
    unclear(found, whole);
  else {
    otherPackages(found, name, words.slice(1), cwd);
    if (name === "curl" || name === "wget") address(found, argv);
    if (given.includes("/") && !given.includes(unknown))
      script(found, resolve(cwd, given), cwd, level, false);
  }
}

/** What the lists, the mode and the answers of a person say about all found. */
function verdict(found: Found): Verdict {
  if (found.never) return { verdict: "never", what: found.never };
  const { allowed, refused, mode } = found.rules;
  const no = found.asks.find((one) =>
    refused.some((w) => sameWish(w, one.wish)),
  );
  if (no) return { verdict: "no", what: no.wish.what };
  const open = found.asks.find(
    (one) =>
      !(one.unclear && found.rules.lenient) &&
      !allowed.some((w) => sameWish(w, one.wish)) &&
      // By itself only for a command that is written out on the list.
      !(mode === "auto" && one.wish.kind === "command" && !one.unclear),
  );
  if (open?.unclear && found.rules.textOnly)
    return { verdict: "unread", what: open.wish.what };
  return open ?? { verdict: "run" };
}

const nothing = (rules: Rules): Found => ({ asks: [], rules, seen: new Set() });

/** A line of shell, as an agent writes it. */
export function judgeLine(
  text: string,
  rules: Rules,
  cwd = rules.root,
): Verdict {
  const found = nothing(rules);
  line(found, text, cwd, 0);
  const whole: Wish = { kind: "command", what: short(text) };
  // A yes for a line that could not be read counts for that line.
  if (rules.allowed.some((one) => sameWish(one, whole)))
    found.asks = found.asks.filter((one) => !one.unclear);
  // Such a line is asked about as a whole.
  else for (const one of found.asks) if (one.unclear) one.wish = whole;
  return verdict(found);
}

/** A program that is started, with its words as they are. */
export function judgeCommand(
  argv: string[],
  rules: Rules,
  cwd = rules.root,
): Verdict {
  const found = nothing(rules);
  start(
    found,
    { words: argv, piped: false },
    cwd,
    0,
    argv.map(quoted).join(" "),
  );
  return verdict(found);
}

/** What an agent is told when something does not run. */
export function refusal(one: Exclude<Verdict, { verdict: "run" }>): string {
  if (one.verdict === "never")
    return `Not allowed here: “${one.what}”. It cannot run, in no way. Go on without it.`;
  if (one.verdict === "no")
    return `A person has said no to “${one.what}”. Go on without it.`;
  if (one.verdict === "unread")
    return "This line does not run, because it cannot be read before it does. Use one plain command to look at something. Nothing has to be written or put together with a command: your last message is the document.";
  return `“${one.wish.what}” needs a yes from a person first. It is being asked for now. End your work.`;
}
