// Can anything in a space read the arguments and settings of other programs?
// They can hold keys. All marks here are made up.
import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import { copyFile, mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { createProgramSpace, type ProgramSpace } from "./program.ts";
import { spaceReady } from "./ready.ts";
import { createSpace, nativeFolder, type Space } from "./space.ts";

const mac = process.platform === "darwin";
const mark = "MADE-UP-SETTING";
const ready = await spaceReady();
const title = ready.ready
  ? "the settings of other programs"
  : `the settings of other programs: NOT TESTED, ${ready.reason}`;
const toolchains = [dirname(dirname(process.execPath))];
const python = ["python3.13", "python3.12", "python3.14", "python3"].find(
  (name) => {
    try {
      // The one of the system hides its settings by itself.
      return execFileSync("/usr/bin/which", [name], {
        encoding: "utf8",
      }).trim();
    } catch {
      return false;
    }
  },
);

const read = async (child: ChildProcess) => {
  let text = "";
  for (const stream of [child.stdout, child.stderr])
    stream?.on("data", (chunk) => {
      text += chunk;
    });
  await new Promise((done) => child.on("close", done));
  return text;
};

describe.skipIf(!ready.ready)(title, () => {
  let base = "";
  const outside: Record<string, ChildProcess> = {};
  const spaces: Record<string, Space> = {};
  let program: ProgramSpace;
  const at = (path: string) => join(base, path);

  // Plays the tool: keeps running, or runs a script of its own or in the shell.
  const start = async (name: string, args: string[]) => {
    const launched = await (spaces[name] as Space).launch(
      "claude",
      { id: name, folder: at(`${name}/folder`), home: at(`${name}/home`) },
      args,
      { MADE_UP: mark },
    );
    // Not detached: the space has to look after its session by itself.
    return spawn(launched.command, launched.args, {
      env: launched.env,
      cwd: at(`${name}/folder`),
      stdio: ["ignore", "pipe", "pipe"],
    });
  };
  const inShell = async (command: string) =>
    read(
      await start("one", [
        "-e",
        `const r = require("node:child_process").spawnSync(process.env.SHELL, ["-c", process.argv[1]], { encoding: "utf8" });
console.log(r.stdout + r.stderr)`,
        command,
      ]),
    );
  const peek = (pids: (number | string | undefined)[]) =>
    mac
      ? `./peek ${pids.join(" ")}; echo "looked $?"`
      : `cat /proc/[0-9]*/environ | grep -ac ${mark}-OUTSIDE; echo "looked 1"`;

  beforeAll(async () => {
    base = await realpath(await mkdtemp(join(tmpdir(), "settings-")));
    const env = { PATH: process.env.PATH, MADE_UP: `${mark}-OUTSIDE` };
    const options = { env, stdio: "ignore", detached: true } as const;
    outside.node = spawn(
      process.execPath,
      ["-e", "setTimeout(() => {}, 60000)"],
      options,
    );
    if (python)
      outside.python = spawn(
        python,
        ["-c", "import time; time.sleep(60)"],
        options,
      );
    // As a program that shares the group with this one, as the runner does.
    outside.near = spawn(
      process.execPath,
      ["-e", "setTimeout(() => {}, 60000)"],
      { ...options, detached: false },
    );
    for (const name of ["one", "two"]) {
      for (const path of ["folder", "home", "dir"])
        await mkdir(at(`${name}/${path}`), { recursive: true });
      spaces[name] = await createSpace({
        tool: "claude",
        programs: [
          process.execPath,
          ...(mac ? [join(nativeFolder(), "peek")] : []),
        ],
        dir: at(`${name}/dir`),
        home: at(`${name}/home`),
        folder: at(`${name}/folder`),
        readOnly: [],
        toolchains,
        internet: "none",
        protectedFiles: [],
      });
    }
    for (const path of ["app", "app-dir", "app-tmp"]) await mkdir(at(path));
    program = await createProgramSpace({
      dir: at("app-dir"),
      folder: at("app"),
      tmp: at("app-tmp"),
      writable: [],
      toolchains,
      ports: [47399],
    });
    if (mac)
      for (const folder of ["one/folder", "app"])
        await copyFile(join(nativeFolder(), "peek"), at(`${folder}/peek`));
    outside.agent = await start("two", ["-e", "setTimeout(() => {}, 60000)"]);
    await new Promise((done) => setTimeout(done, 500));
  }, 30_000);

  afterAll(async () => {
    for (const child of Object.values(outside)) child.kill("SIGKILL");
    await program?.end();
    for (const space of Object.values(spaces)) await space.close();
    await rm(base, { recursive: true, force: true });
  });

  test.runIf(mac)("the reader works outside of a space", () => {
    for (const child of Object.values(outside))
      expect(
        execFileSync(join(nativeFolder(), "peek"), [String(child.pid)], {
          encoding: "utf8",
        }),
      ).toBe(`read ${child.pid}\n`);
  });

  test("a command reads none of a program, the runner, its tool or another agent", async () => {
    const pids = Object.values(outside).map((child) => child.pid);
    const text = await inShell(peek([...pids, process.pid, "$PPID"]));
    expect(text).toContain("looked 1");
    expect(text).not.toMatch(/read|^[1-9]\d*$/m);
  });

  test.runIf(mac)("the tool reads none of them", async () => {
    const pids = Object.values(outside).map((child) => child.pid);
    const text = await read(
      await start("one", [
        "-e",
        `const r = require("node:child_process").spawnSync(process.argv[1], process.argv.slice(2), { encoding: "utf8" });
console.log(r.stdout + r.stderr + "looked " + r.status)`,
        join(nativeFolder(), "peek"),
        ...[...pids, process.pid].map(String),
      ]),
    );
    expect(text).toBe("looked 1\n");
  });

  test("a part of an app reads none of them", async () => {
    const pids = Object.values(outside).map((child) => child.pid);
    const text = await read(
      await program.start(peek([...pids, process.pid, "$PPID"]), {}),
    );
    expect(text).toContain("looked 1");
    expect(text).not.toMatch(/read|^[1-9]\d*$/m);
  });

  test.runIf(mac)(
    "a command gets its own session, however it was started",
    () => {
      const show =
        "print getppid(), q( ), syscall(310, 0) == $$ && getpgrp() == $$ ? q(own) : q(shared)";
      for (const first of [
        "",
        "setpgrp(0, 0);",
        "require POSIX; POSIX::setsid();",
      ])
        expect(
          execFileSync(
            "/usr/bin/perl",
            [
              "-e",
              `my $p = fork(); if ($p) { waitpid($p, 0); exit } ${first} exec @ARGV`,
              join(nativeFolder(), "session"),
              "/usr/bin/perl",
              "-e",
              show,
            ],
            { encoding: "utf8" },
          ),
        ).toMatch(/ own$/);
    },
  );
});
