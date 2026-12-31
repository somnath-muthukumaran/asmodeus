// A closed space for one run. The tool is in an outer space that reaches its own
// sign-in and its own service. Every command it runs is in an inner space that
// reaches neither. If anything is missing, nothing starts.
import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import {
  chmod,
  copyFile,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  realpath,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { connect, createServer, type Server } from "node:net";
import { tmpdir } from "node:os";
import { delimiter, dirname, extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { writeGuard } from "../policy/space.ts";
import type { Launch, Launched } from "../providers/types.ts";
import { enterScript, innerArgs, outerArgs, own } from "./linux.ts";
import { innerProfile, outerProfile, shells } from "./mac.ts";
import { givePorts } from "./ports.ts";
import { findProtected } from "./protected.ts";
import { hostsFor, startProxy, toolHosts } from "./proxy.ts";
import { NotReady, spaceReady } from "./ready.ts";
import type { Plan, SpaceOptions } from "./types.ts";

const run = promisify(execFile);
const here = dirname(fileURLToPath(import.meta.url));

export interface Space {
  launch: Launch;
  /** The ports a test may use. Commands find them in PORT and ASMODEUS_PORTS. */
  ports: number[];
  /** Addresses that commands asked for and did not get. */
  refused(): string[];
  /** Programs that are still in this space. */
  left(): Promise<number[]>;
  /** Ends everything that is still in this space. */
  close(): Promise<void>;
}

/** The small programs for a Mac. They are built with the runner. */
export const nativeFolder = () =>
  process.env.ASMODEUS_NATIVE ?? join(here, "../../dist/native");

/** Starts a space on a Mac, always in a session of its own. */
export const inSession = (args: string[]) => ({
  command: join(nativeFolder(), "session"),
  args: ["/usr/bin/sandbox-exec", ...args],
});

/** The program that joins ports inside a space on Linux. */
export const insideScript = () =>
  join(here, `inside${extname(import.meta.url)}`);

const bins = (toolchains: string[]) =>
  toolchains.map((path) => join(path, "bin"));

// Git of the Mac is found through a slow search that the space would block.
export const developerFolder = () =>
  process.platform === "darwin"
    ? run("/usr/bin/xcode-select", ["-p"]).then(
        ({ stdout }) => stdout.trim(),
        () => "",
      )
    : Promise.resolve("");

/** What every command in a space finds in its environment. */
export function commandEnvironment(options: {
  toolchains: string[];
  tmp: string;
  developer: string;
}): Record<string, string> {
  const { toolchains, tmp, developer } = options;
  const mac = process.platform === "darwin";
  // With all of Xcode the compiler of /usr/bin only looks for the real one,
  // which fails in a closed space. So the real one comes first.
  const compiler =
    developer && join(developer, "Toolchains/XcodeDefault.xctoolchain/usr/bin");
  const xcode = compiler && existsSync(compiler) ? compiler : "";
  return {
    PATH: [
      ...bins(toolchains),
      ...(mac ? ["/opt/homebrew/bin"] : []),
      ...(xcode ? [xcode] : []),
      ...(developer ? [join(developer, "usr/bin")] : []),
      "/usr/local/bin",
      "/usr/bin",
      "/bin",
      "/usr/sbin",
      "/sbin",
    ].join(delimiter),
    HOME: join(tmp, "home"),
    TMPDIR: tmp,
    // zsh writes what stands between “<<EOF” and “EOF” into a file there, and
    // into /tmp when it is told nothing.
    TMPPREFIX: join(tmp, "zsh"),
    LANG: mac ? "en_US.UTF-8" : "C.UTF-8",
    TERM: "dumb",
    CI: "1",
    GIT_TERMINAL_PROMPT: "0",
    GOTOOLCHAIN: "local",
    // The closed space of a Mac has no events of files. Next.js then takes its
    // own folder for deleted, unless it looks by itself.
    ...(mac ? { WATCHPACK_POLLING: "1000" } : {}),
    ...(developer ? { DEVELOPER_DIR: developer } : {}),
    ...(xcode
      ? {
          SDKROOT: join(
            developer,
            "Platforms/MacOSX.platform/Developer/SDKs/MacOSX.sdk",
          ),
        }
      : {}),
  };
}

export const proxyEnvironment = (port: number): Record<string, string> => {
  const proxy = `http://127.0.0.1:${port}`;
  return {
    HTTPS_PROXY: proxy,
    HTTP_PROXY: proxy,
    https_proxy: proxy,
    http_proxy: proxy,
    // Node, and what it downloads its tools with, looks for them only then.
    NODE_USE_ENV_PROXY: "1",
    NO_PROXY: "127.0.0.1,localhost",
    no_proxy: "127.0.0.1,localhost",
  };
};

async function realPlan(
  options: SpaceOptions,
): Promise<Omit<Plan, "ports" | "toolProxy" | "commandProxy">> {
  const all = (paths: string[]) => Promise.all(paths.map((p) => realpath(p)));
  const dir = await realpath(options.dir);
  const home = await realpath(options.home);
  const folder = await realpath(options.folder);
  const readOnly = await all(options.readOnly);
  // Folders that hold each other would open more than was asked for.
  for (const [a, b] of [
    [dir, folder],
    [home, folder],
    ...readOnly.map((r) => [r, dir]),
    ...readOnly.map((r) => [r, home]),
  ] as [string, string][])
    if (`${a}/`.startsWith(`${b}/`) || `${b}/`.startsWith(`${a}/`))
      throw new Error("The folders of a run must lie apart.");
  for (const path of [dir, home, folder, ...readOnly])
    if (path === "/" || /["\n\\]/.test(path))
      throw new Error("A folder has a name that cannot be used.");
  return {
    ...options,
    dir,
    home,
    folder,
    readOnly,
    programs: await all(options.programs),
    toolchains: await all(options.toolchains),
    tmp: join(home, "tmp"),
  };
}

/** Links the places of the sign-in into the home. Nothing is read or copied. */
async function linkSignIn(plan: Plan): Promise<void> {
  for (const file of plan.signIn?.files ?? []) {
    const link = join(plan.home, file.inHome);
    await mkdir(dirname(link), { recursive: true });
    if (process.platform === "darwin" || file.database)
      await symlink(file.real, link);
    // On Linux the file itself is put over an empty one.
    else await writeFile(link, "", { flag: "wx", mode: 0o600 });
  }
}

export async function createSpace(options: SpaceOptions): Promise<Space> {
  const ready = await spaceReady();
  if (!ready.ready) throw new NotReady(ready);
  const mac = process.platform === "darwin";
  const paths = await realPlan(options);
  await mkdir(paths.tmp, { recursive: true });
  const internet = options.readsOutside ? "none" : options.internet;
  const hosts = hostsFor(internet);
  const password = randomBytes(18).toString("hex");
  const closers: (() => void | Promise<void>)[] = [];
  const close = async () => {
    for (const one of closers.splice(0).reverse()) await one();
  };

  try {
    const sockets = mac ? "" : await mkdtemp(join(tmpdir(), "asm-"));
    if (sockets)
      closers.push(() => rm(sockets, { recursive: true, force: true }));
    const given = await givePorts();
    closers.push(given.giveBack);
    const forTool = await startProxy({
      hosts: toolHosts[options.tool],
      password,
      ...(mac ? {} : { socket: join(sockets, "tool") }),
    });
    closers.push(forTool.close);
    const forCommands = await startProxy({
      hosts:
        hosts === "any" || options.readsOutside
          ? hosts
          : [...hosts, ...(options.hosts ?? [])],
      ...(options.guard ? { asked: options.guard.asked } : {}),
      ...(mac ? {} : { socket: join(sockets, "commands") }),
    });
    closers.push(forCommands.close);
    const plan: Plan = {
      ...paths,
      ports: given.ports,
      toolProxy: mac ? forTool.port : 47001,
      commandProxy: mac ? forCommands.port : 47002,
    };
    if (options.guard)
      plan.guarded = await writeGuard(
        plan.dir,
        { ...options.guard.rules, root: plan.folder },
        plan.commandProxy,
      );
    await linkSignIn(plan);

    const developer = await developerFolder();
    const commandEnv: Record<string, string> = {
      ...commandEnvironment({ ...plan, developer }),
      ...proxyEnvironment(plan.commandProxy),
      PORT: String(plan.ports[0]),
      ASMODEUS_PORTS: plan.ports.join(","),
    };
    if (plan.guarded)
      commandEnv.PATH = `${plan.guarded.bin}${delimiter}${commandEnv.PATH}`;
    await mkdir(commandEnv.HOME as string, { recursive: true });
    const toolProxy = `http://run:${password}@127.0.0.1:${plan.toolProxy}`;
    const toolEnv = {
      SHELL: mac ? join(plan.dir, "bin/bash") : "/bin/bash",
      PATH: [
        ...(mac ? [join(plan.dir, "bin")] : []),
        ...bins(plan.toolchains),
        "/usr/bin",
        "/bin",
      ].join(delimiter),
      HTTPS_PROXY: toolProxy,
      https_proxy: toolProxy,
      NO_PROXY: "127.0.0.1,localhost",
      no_proxy: "127.0.0.1,localhost",
      SSL_CERT_FILE: mac
        ? "/etc/ssl/cert.pem"
        : "/etc/ssl/certs/ca-certificates.crt",
    };

    if (mac) await prepareMac(plan, commandEnv);
    else await prepareLinux(plan, commandEnv);
    const left = () => programsIn(plan.dir, plan.tmp);
    // Runs first of all: nothing may be left when the ways out are taken away.
    closers.push(() => endAll(plan.dir, plan.tmp));

    const launch: Launch = async (tool, place, args, env) => {
      if (tool !== plan.tool || (await realpath(place.folder)) !== plan.folder)
        throw new Error("This space was made for another run.");
      const all = { ...env, ...toolEnv };
      const program = plan.programs[0] as string;
      const bridge = Number(env.PASEO_OPENCODE_BRIDGE_PORT) || undefined;
      const plugin = place.plugin && (await realpath(place.plugin));
      if (mac) {
        const profile = join(plan.dir, "outer.sb");
        await writeFile(
          profile,
          outerProfile(plan, bridge ? [bridge] : [], plugin),
        );
        return {
          ...inSession(["-f", profile, program, ...args]),
          env: all,
        };
      }
      return launchLinux(
        plan,
        program,
        args,
        all,
        sockets,
        bridge,
        closers,
        plugin,
      );
    };
    return {
      launch,
      ports: plan.ports,
      refused: forCommands.refused,
      left,
      close,
    };
  } catch (error) {
    await close();
    throw error;
  }
}

/** The programs that are still in a space, also one of a runner that is gone. */
export async function programsIn(dir: string, tmp: string): Promise<number[]> {
  if (process.platform !== "darwin") return stillRunning(dir);
  const { stdout } = await run(join(nativeFolder(), "left"), [tmp, dir]);
  return stdout.split("\n").filter(Boolean).map(Number);
}

export async function endAll(dir: string, tmp: string): Promise<void> {
  for (let round = 0; round < 20; round++) {
    const still = await programsIn(dir, tmp);
    if (still.length === 0) return;
    for (const pid of still)
      try {
        process.kill(pid, "SIGKILL");
      } catch {
        // It ended by itself.
      }
    await new Promise((done) => setTimeout(done, 50));
  }
  throw new Error("Programs of this run could not be ended.");
}

async function prepareMac(plan: Plan, env: Record<string, string>) {
  await mkdir(join(plan.dir, "bin"));
  for (const name of shells) {
    const shell = join(plan.dir, "bin", name);
    await copyFile(join(nativeFolder(), "enter"), shell);
    await chmod(shell, 0o500);
  }
  await writeFile(join(plan.dir, "inner.sb"), innerProfile(plan));
  await writeFile(
    join(plan.dir, "inner.env"),
    Object.entries(env)
      .map(([name, value]) => `${name}=${value}\n`)
      .join(""),
  );
}

async function prepareLinux(plan: Plan, env: Record<string, string>) {
  await writeFile(
    join(plan.dir, "inner.args"),
    innerArgs(plan, env)
      .map((arg) => `${arg}\0`)
      .join(""),
  );
  await writeFile(join(plan.dir, "enter"), enterScript(plan.guarded?.line), {
    mode: 0o500,
  });
  await writeFile(join(plan.dir, "blank"), "", { mode: 0o000 });
}

async function launchLinux(
  plan: Plan,
  program: string,
  args: string[],
  env: Record<string, string>,
  sockets: string,
  bridge: number | undefined,
  closers: (() => void | Promise<void>)[],
  plugin?: string,
): Promise<Launched> {
  const inside = (name: string) => `${own}/sockets/${name}`;
  const out = [
    { port: plan.toolProxy, socket: inside("tool") },
    { port: plan.commandProxy, socket: inside("commands") },
  ];
  const into: { port: number; socket: string }[] = [];
  const listen = async (from: string | number, to: string | number) => {
    const server = await pass(from, to);
    closers.push(() => void server.close());
  };
  if (bridge) {
    const socket = join(sockets, "bridge");
    if (!existsSync(socket)) await listen(socket, bridge);
    out.push({ port: bridge, socket: inside("bridge") });
  }
  // A tool with a server of its own is reached from outside.
  const asked = args.flatMap((arg, i) =>
    arg === "--port"
      ? [args[i + 1]]
      : arg.startsWith("--port=")
        ? [arg.slice(7)]
        : [],
  )[0];
  if (args[0] === "serve" && Number(asked) > 0) {
    const name = `server-${asked}`;
    await rm(join(sockets, name), { force: true });
    await listen(Number(asked), join(sockets, name));
    into.push({ port: Number(asked), socket: inside(name) });
  }
  const hidden = (
    await Promise.all(
      [plan.folder, ...plan.readOnly].map((root) =>
        findProtected(root, plan.protectedFiles),
      ),
    )
  ).flat();
  const script = insideScript();
  const space = outerArgs({
    plan,
    hidden,
    sockets,
    node: process.execPath,
    inside: script,
    env,
    ...(plugin ? { plugin } : {}),
  });
  return {
    ...(await bubblewrap(plan.dir, "outer", space, [
      process.execPath,
      script,
      JSON.stringify({ out, into }),
      program,
      ...args,
    ])),
    env: { PATH: "/usr/bin:/bin" },
    // Bubblewrap twice, and the program that joins the ports.
    levels: 3,
  };
}

/** Starts a space so that the runner, also the next one, finds it again. */
export async function bubblewrap(
  dir: string,
  name: string,
  space: string[],
  command: string[],
) {
  // Read from a file, because everybody on the computer can see arguments.
  const file = join(dir, `${name}-${randomBytes(6).toString("hex")}.args`);
  await writeFile(file, space.map((arg) => `${arg}\0`).join(""), {
    mode: 0o600,
  });
  return {
    command: "/bin/sh",
    args: [
      "-c",
      // The number stays the same, because every exec keeps it.
      'echo $$ >"$1.pid" && exec 9<"$1" || exit 126; shift; exec /usr/bin/bwrap --args 9 -- "$@"',
      "sh",
      file,
      ...command,
    ],
  };
}

/** The outer spaces of a run on Linux. When one ends, all inside ends too. */
async function stillRunning(dir: string): Promise<number[]> {
  const found: number[] = [];
  for (const name of await readdir(dir)) {
    if (!name.endsWith(".pid")) continue;
    const pid = Number(await readFile(join(dir, name), "utf8"));
    if (!(pid > 1)) continue;
    // The number can belong to another program by now.
    const args = await readFile(`/proc/${pid}/cmdline`, "utf8").catch(() => "");
    if (args.startsWith("/usr/bin/bwrap\0") || args.includes(dir))
      found.push(pid);
  }
  return found;
}

/** Joins a port or socket outside with one of the space. */
export async function pass(
  from: string | number,
  to: string | number,
): Promise<Server> {
  const server = createServer((client) => {
    const other =
      typeof to === "string" ? connect(to) : connect(to, "127.0.0.1");
    client.on("error", () => other.destroy());
    other.on("error", () => client.destroy());
    client.on("close", () => other.destroy());
    other.on("close", () => client.destroy());
    client.pipe(other);
    other.pipe(client);
  });
  await new Promise<void>((done, failed) => {
    server.on("error", failed);
    if (typeof from === "string") server.listen(from, done);
    else server.listen(from, "127.0.0.1", done);
  });
  server.unref();
  return server;
}
