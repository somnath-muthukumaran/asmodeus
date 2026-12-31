// A closed space without a coding tool, for one part of an app that is running.
// Everything in it runs in the kind of space that the commands of an agent run
// in: no sign-in, no keychain, and no port that was not named. Installing may
// reach the package registries, which is a launch of its own.
import { type ChildProcess, spawn } from "node:child_process";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { createServer, type Server, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { own, programArgs } from "./linux.ts";
import { innerProfile } from "./mac.ts";
import { registryHosts, startProxy } from "./proxy.ts";
import { spaceReady } from "./ready.ts";
import {
  bubblewrap,
  commandEnvironment,
  developerFolder,
  endAll,
  inSession,
  insideScript,
  pass,
  programsIn,
  proxyEnvironment,
} from "./space.ts";
import type { CommandPlan } from "./types.ts";

export interface How {
  /** Ports of this computer that it may call. */
  reaches?: number[];
  /** Its own ports are to be reached from outside. */
  listens?: boolean;
  /** It may install software. */
  registry?: boolean;
  /** The addresses outside of this computer that it may call. No others. */
  hosts?: string[];
}

export interface ProgramSpace {
  /** Starts a command in the folder. Its output is piped. */
  start(
    command: string,
    env: Record<string, string>,
    how?: How,
  ): Promise<ChildProcess>;
  /** Ends every program in this space and takes its ways out away. */
  end(): Promise<void>;
  /** Programs that are still in this space. */
  left(): Promise<number[]>;
}

export async function createProgramSpace(options: {
  /** A new folder of the runner for this space. Nothing inside can write it. */
  dir: string;
  /** The one repository that runs here. */
  folder: string;
  /** A folder for HOME and TMPDIR, kept from one launch to the next. */
  tmp: string;
  writable: string[];
  /** More folders it may read, such as the other repositories of the app. */
  readOnly?: string[];
  toolchains: string[];
  /** Its own ports, given before anything starts. */
  ports: number[];
}): Promise<ProgramSpace> {
  const ready = await spaceReady();
  if (!ready.ready) throw new Error(ready.reason);
  const mac = process.platform === "darwin";
  const all = (paths: string[]) => Promise.all(paths.map((p) => realpath(p)));
  await mkdir(join(options.tmp, "home"), { recursive: true });
  const dir = await realpath(options.dir);
  const plan: CommandPlan = {
    folder: await realpath(options.folder),
    tmp: await realpath(options.tmp),
    writable: await all(options.writable),
    toolchains: await all(options.toolchains),
    ports: options.ports,
    readOnly: await all(options.readOnly ?? []),
    // The folder is a fresh checkout and the app may use what is in it.
    protectedFiles: [],
    commandProxy: 0,
  };
  for (const path of [dir, plan.folder, plan.tmp, ...(plan.writable ?? [])])
    if (path === "/" || /["\n\\]/.test(path))
      throw new Error("A folder has a name that cannot be used.");
  const env = {
    ...commandEnvironment({ ...plan, developer: await developerFolder() }),
    PORT: String(plan.ports[0]),
    ASMODEUS_PORTS: plan.ports.join(","),
  };
  // For the next runner, if this one is killed.
  await writeFile(join(dir, "home"), plan.tmp);

  const children = new Set<ChildProcess>();
  const closers: (() => unknown)[] = [];
  let count = 0;

  const launch = async (
    command: string,
    given: Record<string, string>,
    how: How,
  ) => {
    const reaches = how.reaches ?? [];
    const shell = ["/bin/sh", "-c", command];
    let sockets = "";
    if (!mac) {
      sockets = await mkdtemp(join(tmpdir(), "asm-"));
      const made = sockets;
      closers.push(() => rm(made, { recursive: true, force: true }));
      // Also for the next runner.
      await writeFile(join(dir, `sockets-${count++}`), sockets);
    }
    let port = 0;
    if (how.registry || how.hosts?.length) {
      const proxy = await startProxy({
        hosts: [...(how.registry ? registryHosts : []), ...(how.hosts ?? [])],
        ...(mac ? {} : { socket: join(sockets, "commands") }),
      });
      closers.push(proxy.close);
      port = mac ? proxy.port : 47002;
    }
    const full = { ...env, ...(port ? proxyEnvironment(port) : {}), ...given };
    if (mac) {
      const profile = join(dir, `space-${count++}.sb`);
      await writeFile(
        profile,
        innerProfile({ ...plan, commandProxy: port }, reaches),
      );
      return {
        ...inSession(["-f", profile, ...shell]),
        env: full,
      };
    }
    const inside = (name: string) => `${own}/sockets/${name}`;
    const out = port ? [{ port, socket: inside("commands") }] : [];
    for (const one of reaches) {
      const server = await pass(join(sockets, `out-${one}`), one);
      closers.push(() => void server.close());
      out.push({ port: one, socket: inside(`out-${one}`) });
    }
    const back: { port: number; socket: string }[] = [];
    for (const one of how.listens ? plan.ports : []) {
      closers.push(await fromInside(join(sockets, `back-${one}`), one));
      back.push({ port: one, socket: inside(`back-${one}`) });
    }
    const script = insideScript();
    const space = programArgs({
      plan,
      sockets,
      node: process.execPath,
      inside: script,
      env: full,
    });
    return {
      ...(await bubblewrap(dir, "program", space, [
        process.execPath,
        script,
        JSON.stringify({ out, into: [], back }),
        ...shell,
      ])),
      env: { PATH: "/usr/bin:/bin" },
    };
  };

  return {
    async start(command, given, how = {}) {
      const launched = await launch(command, given, how);
      const child = spawn(launched.command, launched.args, {
        cwd: plan.folder,
        env: launched.env,
        stdio: ["ignore", "pipe", "pipe"],
        // A group of its own, so that all of it can be ended at once.
        detached: true,
      });
      children.add(child);
      return child;
    },
    async end() {
      for (const child of children) endGroup(child);
      children.clear();
      await endAll(dir, plan.tmp);
      for (const close of closers.splice(0).reverse()) await close();
    },
    left: () => programsIn(dir, plan.tmp),
  };
}

/** Ends a program that was started here, and what is in its group. */
export function endGroup(child: ChildProcess) {
  if (!child.pid || child.exitCode !== null || child.signalCode !== null)
    return;
  try {
    process.kill(-child.pid, "SIGKILL");
  } catch {
    // It ended by itself.
  }
}

/**
 * Opens a port of this computer for one that is inside a space. The space calls
 * the socket and waits; each caller of the port gets one of these lines. The
 * port opens with the first line, so it is closed until the app answers.
 */
async function fromInside(socket: string, port: number) {
  const open = new Set<Socket>();
  const idle: Socket[] = [];
  const callers: Socket[] = [];
  const keep = (one: Socket, list: Socket[]) => {
    open.add(one);
    list.push(one);
    one.on("error", () => one.destroy());
    one.on("close", () => {
      open.delete(one);
      const at = list.indexOf(one);
      if (at >= 0) list.splice(at, 1);
    });
  };
  const joinUp = () => {
    while (idle.length > 0 && callers.length > 0) {
      const line = idle.shift() as Socket;
      const caller = callers.shift() as Socket;
      line.on("close", () => caller.destroy());
      caller.on("close", () => line.destroy());
      line.write(".");
      caller.pipe(line);
      line.pipe(caller);
    }
  };
  let outside: Server | undefined;
  const lines = createServer((line) => {
    keep(line, idle);
    if (!outside) {
      outside = createServer((caller) => {
        keep(caller, callers);
        joinUp();
      });
      outside.on("error", () => {});
      outside.listen(port, "127.0.0.1");
      outside.unref();
    }
    joinUp();
  });
  await new Promise<void>((done, failed) => {
    lines.on("error", failed);
    lines.listen(socket, done);
  });
  lines.unref();
  return () => {
    lines.close();
    outside?.close();
    for (const one of open) one.destroy();
  };
}
