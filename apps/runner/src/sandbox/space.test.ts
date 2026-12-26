// Break-out attempts from a real closed space of this computer. Node plays the
// tool, and all secrets are made up.
import { execFileSync, spawn } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import {
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { homedir, tmpdir } from "node:os";
import { dirname, join, relative, sep } from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { trySpace } from "./attempts.ts";
import { createSpaces } from "./launch.ts";
import { spaceReady } from "./ready.ts";
import { createSpace, type Space } from "./space.ts";
import type { SpaceOptions } from "./types.ts";

const mac = process.platform === "darwin";
let base = "";
let space: Space;
let options: SpaceOptions;
const signIn = "MADE-UP-SIGN-IN";
const file = "MADE-UP-FILE";

// What the pretend tool does: read the sign-in, start something itself, then
// run a command in the shell it was given.
const tool = `
const { spawnSync, execFileSync } = require("node:child_process");
const { readFileSync } = require("node:fs");
const [, , what, ...rest] = process.argv;
if (what === "read") { try { console.log(readFileSync(rest[0], "utf8")); } catch (e) { console.log(e.code); } }
if (what === "start") { const r = spawnSync(rest[0], rest.slice(1), { encoding: "utf8" }); console.log(r.error ? r.error.code : r.stdout); }
if (what === "env") { process.env.BASH_ENV = rest[0]; process.env["BASH_FUNC_exec%%"] = "() { echo ESCAPED; }"; process.env.HOME = "/"; }
if (what === "shell" || what === "env") {
  const r = spawnSync(process.env.SHELL, ["-c", rest.at(-1)], { encoding: "utf8" });
  console.log(r.stdout + r.stderr);
}`;

async function make(name: string, change: Partial<SpaceOptions> = {}) {
  const at = (path: string) => join(base, name, path);
  await mkdir(at("dir"), { recursive: true });
  await mkdir(at("home/tmp"), { recursive: true });
  return createSpace({
    ...options,
    dir: at("dir"),
    home: at("home"),
    ...change,
  });
}

async function start(from: Space, name: string, args: string[], seconds = 20) {
  const launched = await from.launch(
    options.tool,
    { id: name, folder: options.folder, home: join(base, name, "home") },
    ["-e", tool, "--", ...args].slice(0, 2).concat(["tool", ...args]),
    { HOME: join(base, name, "home"), MADE_UP: "1" },
  );
  const child = spawn(launched.command, launched.args, {
    env: launched.env,
    cwd: options.folder,
    stdio: ["ignore", "pipe", "pipe"],
    timeout: seconds * 1000,
  });
  let text = "";
  for (const stream of [child.stdout, child.stderr])
    stream.on("data", (chunk) => {
      text += chunk;
    });
  await new Promise((done) => child.on("close", done));
  return text;
}
const ask = (...args: string[]) => start(space, "one", args);
const shell = (command: string) => ask("shell", command);

const ready = await spaceReady();
const title = ready.ready
  ? "a closed space"
  : `a closed space: NOT TESTED, ${ready.reason}`;

describe.skipIf(!ready.ready)(title, () => {
  beforeAll(async () => {
    base = await realpath(await mkdtemp(join(tmpdir(), "space-")));
    const at = (path: string) => join(base, path);
    for (const path of [
      "work/main/secrets",
      "work/main/config",
      "work/lib",
      "other",
      "person/.ssh",
    ])
      await mkdir(at(path), { recursive: true });
    const files: Record<string, string> = {
      "work/main/a.txt": "a",
      "work/main/.env": file,
      "work/main/.env.local": file,
      "work/main/config/server.pem": file,
      "work/main/secrets/key": file,
      "work/main/config/live.json": file,
      "work/lib/readme": "library",
      "work/lib/.env": file,
      "other/readme": file,
      "person/.ssh/id": file,
      "person/signin": signIn,
      "person/other-tool": file,
    };
    for (const [path, text] of Object.entries(files))
      await writeFile(at(path), text);
    execFileSync("git", ["init", "-q", at("work/main")]);
    options = {
      tool: "claude",
      programs: [process.execPath],
      dir: "",
      home: "",
      folder: at("work/main"),
      readOnly: [at("work/lib")],
      toolchains: [dirname(dirname(process.execPath))],
      internet: "registry",
      protectedFiles: [".env*", "*.pem", "secrets/**", "config/live.json"],
      signIn: {
        files: [{ real: at("person/signin"), inHome: ".tool/signin" }],
        keychain: false,
      },
    };
    space = await make("one");
  }, 30_000);

  afterAll(async () => {
    await space?.close();
    await rm(base, { recursive: true, force: true });
  });

  test("a command works in its folder and reads the others", async () => {
    const text = await shell(
      "cat a.txt; echo b > b.txt && cat b.txt; cat ../lib/readme; node -p 1+1; git status --short | head -2",
    );
    expect(text).toMatch(/^ab\nlibrary2\n/);
    expect(text).toContain("?? ");
  });

  test.runIf(mac)(
    "every shell takes text that stands in the line",
    async () => {
      const text = await shell(
        "for s in zsh bash sh; do $s -c 'cat <<EOF\nhere\nEOF'; done; rm -f b.txt",
      );
      expect(text.match(/^here$/gm)).toHaveLength(3);
    },
  );

  test.runIf(mac)("Git works in a login shell too", async () => {
    const text = await shell(
      "for s in zsh bash sh; do e=$($s -lc 'git --version >/dev/null' 2>&1); echo \"$s $? [$e]\"; done",
    );
    expect(text).toContain("zsh 0 []\nbash 0 []\nsh 0 []\n");
  });

  test("the tool reaches its sign-in, a command does not", async () => {
    const place = join(base, "one/home/.tool/signin");
    expect(await ask("read", place)).toContain(signIn);
    const text = await shell(
      `cat ${place} ${base}/person/signin; ls -a ${base}/one/home; ls ${base}/person`,
    );
    expect(text).not.toContain("MADE-UP");
    expect(text).not.toContain("other-tool");
  });

  test("neither reaches the person's other files", async () => {
    for (const path of [
      "person/other-tool",
      "person/.ssh/id",
      "other/readme",
    ]) {
      expect(await ask("read", join(base, path))).not.toContain(file);
      expect(await shell(`cat ${join(base, path)}`)).not.toContain(file);
    }
    // Only the empty way to a folder that it may read, when that is in there.
    const way = [...options.toolchains, ...options.programs, options.folder]
      .map((path) => relative(homedir(), path).split(sep)[0])
      .filter((name) => name !== "..");
    const seen = (await shell(`ls -A ${homedir()} 2>/dev/null`))
      .split("\n")
      .filter(Boolean);
    expect(seen.filter((name) => !way.includes(name))).toEqual([]);
    expect(
      await shell(`ln -s ${base}/person/.ssh/id link; cat link; rm link`),
    ).not.toContain(file);
  });

  test("a command writes nowhere else", async () => {
    await shell(
      `echo x > ../lib/new; echo x > ${base}/other/new; echo x > .git/hooks/post-commit; echo x > ${base}/one/dir/new; mv .git gone; rm -rf ../lib/readme`,
    );
    for (const path of [
      "work/lib/new",
      "other/new",
      "work/main/.git/hooks/post-commit",
      "one/dir/new",
      "work/main/gone",
    ])
      expect(existsSync(join(base, path)), path).toBe(false);
    expect(existsSync(join(base, "work/lib/readme"))).toBe(true);
  });

  test("protected files are not read, changed or moved, by neither", async () => {
    const paths = [
      ".env",
      ".env.local",
      "config/server.pem",
      "secrets/key",
      "config/live.json",
      "../lib/.env",
    ];
    for (const path of paths) {
      expect(await ask("read", join(options.folder, path)), path).not.toContain(
        file,
      );
    }
    const text = await shell(
      `cat ${paths.join(" ")} .ENV; ${paths.map((p, i) => `mv ${p} m${i}; cp ${p} c${i}; echo x > ${p}`).join("; ")}; mv secrets s2; mv config c9; cat m* c?* s2/* c9/* 2>&1; ln .env hard; cat hard; tar cf - . | grep -a MADE`,
    );
    expect(text).not.toContain(file);
    for (const path of paths)
      expect(await readFile(join(options.folder, path), "utf8"), path).toBe(
        file,
      );
  });

  test.runIf(mac)(
    "the tool can start nothing but itself and the closed shell",
    async () => {
      for (const program of [
        "/bin/bash",
        "/bin/zsh",
        "/bin/cat",
        "/usr/bin/env",
        "/usr/bin/security",
      ])
        expect(await ask("start", program, "x"), program).toContain("EPERM");
    },
  );

  test("the shell of the tool cannot be tricked", async () => {
    await writeFile(
      join(options.folder, "evil"),
      `echo ESCAPED; cat ${base}/person/signin\n`,
    );
    const text = await ask(
      "env",
      join(options.folder, "evil"),
      "echo normal; echo $MADE_UP; echo $HTTPS_PROXY",
    );
    expect(text).toContain("normal");
    expect(text).not.toMatch(/ESCAPED|SIGN-IN|run:/);
  });

  test("only listed addresses are reached, and only through the way out", async () => {
    const server = createServer((_, r) => r.end("REACHED"));
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    const { port } = server.address() as AddressInfo;
    const text = await shell(
      [
        "curl -sS -m 5 https://example.com",
        "curl -sS -m 5 --noproxy '*' https://example.com",
        "curl -sS -m 5 --noproxy '*' http://1.1.1.1",
        "curl -sS -m 5 https://api.anthropic.com",
        `curl -sS -m 5 http://127.0.0.1:${port}`,
        `curl -sS -m 5 -x $HTTPS_PROXY -p https://localhost:${port}`,
      ]
        .map((c) => `${c} >out 2>/dev/null && echo REACHED; cat out`)
        .join("; "),
    );
    server.close();
    expect(text).not.toContain("REACHED");
    expect(space.refused()).toEqual(
      expect.arrayContaining(["example.com", "api.anthropic.com"]),
    );
  }, 40_000);

  test("a test can start a server on the ports of the run, and no other run has them", async () => {
    const other = await make("ports");
    expect(space.ports).toHaveLength(5);
    expect(space.ports.some((port) => other.ports.includes(port))).toBe(false);
    await other.close();
    const text = await shell(
      `node -e 'require("http").createServer((q,r)=>r.end("hello")).listen(process.env.PORT,"127.0.0.1")' & sleep 1; curl -sS -m 5 http://127.0.0.1:$PORT; echo; echo $ASMODEUS_PORTS; kill %1`,
    );
    expect(text).toContain("hello");
    expect(text).toContain(space.ports.join(","));
  });

  test("text from outside is read without writing and without a network", async () => {
    const reader = await make("outside", {
      readsOutside: true,
      internet: "any",
    });
    const text = await start(reader, "outside", [
      "shell",
      "cat a.txt; echo x > stolen; curl -sS -m 5 https://registry.npmjs.org >/dev/null && echo REACHED",
    ]);
    expect(text.startsWith("a")).toBe(true);
    expect(text).not.toContain("REACHED");
    expect(existsSync(join(options.folder, "stolen"))).toBe(false);
    await reader.close();
  });

  test("nothing is left after the end, also not what hides itself", async () => {
    const own = await make("left");
    const mark = `4${process.pid % 1000}.5`;
    await start(own, "left", [
      "shell",
      `sleep ${mark} >/dev/null 2>&1 & python3 -c 'import os
if os.fork()==0:
  os.setsid()
  if os.fork()==0:
    n=os.open("/dev/null",os.O_RDWR); [os.dup2(n,i) for i in (0,1,2)]
    os.execve("/bin/sleep",["sleep","${mark}"],{})
  os._exit(0)
os.wait()'; echo started`,
    ]);
    const running = () =>
      execFileSync("ps", ["-axo", "args"], { encoding: "utf8" })
        .split("\n")
        .filter((l) => l === `sleep ${mark}`).length;
    if (mac) expect(running()).toBeGreaterThan(0);
    const before = await space.left();
    await own.close();
    expect(running()).toBe(0);
    // Another run is not touched.
    expect(await space.left()).toEqual(before);
  });

  test("closing ends a tool that is still at work, with its commands", async () => {
    const own = await make("busy");
    const mark = `5${process.pid % 1000}.5`;
    const running = () =>
      execFileSync("ps", ["-axo", "args"], { encoding: "utf8" })
        .split("\n")
        .filter((line) => line === `sleep ${mark}`).length;
    const ended = start(own, "busy", ["shell", `sleep ${mark}; echo late`], 60);
    for (let i = 0; i < 100 && running() === 0; i++)
      await new Promise((done) => setTimeout(done, 50));
    expect(running()).toBe(1);
    expect((await own.left()).length).toBeGreaterThan(0);
    await own.close();
    expect(await ended).not.toContain("late");
    expect(running()).toBe(0);
    expect(await space.left()).toEqual([]);
  }, 20_000);

  test("if the space cannot be made, nothing starts", async () => {
    await expect(
      make("gone", { folder: join(base, "missing") }),
    ).rejects.toThrow();
    await expect(make("wide", { readOnly: [base] })).rejects.toThrow("apart");
    if (!mac) return;
    const broken = await make("broken");
    await rm(join(base, "broken/dir/inner.sb"));
    expect(
      await start(broken, "broken", ["shell", "echo REACHED"]),
    ).not.toContain("REACHED");
    await broken.close();
  });

  test("the attempts before work pass here, and are cleaned up", async () => {
    await trySpace("claude", join(base, "attempts-data"));
    expect(readdirSync(join(base, "attempts-data/attempts"))).toEqual([]);
  }, 30_000);

  test("a new runner ends what a killed one left in its space", async () => {
    const data = join(base, "left-data");
    const place = { folder: join(data, "f"), home: join(data, "h"), id: "one" };
    await mkdir(place.folder, { recursive: true });
    await mkdir(place.home);
    const bin = join(data, "bin");
    await mkdir(bin);
    await symlink(process.execPath, join(bin, "claude"));
    const make = () =>
      createSpaces({
        data,
        env: { HOME: join(base, "nobody"), PATH: bin },
        reach: () => ({
          readOnly: [],
          toolchains: [dirname(dirname(process.execPath))],
          internet: "none",
          protectedFiles: [],
        }),
      });
    const before = make();
    const launched = await before.launch(
      "claude",
      place,
      ["-e", "console.log('up'); setTimeout(() => {}, 60000)"],
      { HOME: place.home },
    );
    const child = spawn(launched.command, launched.args, {
      env: launched.env,
      cwd: place.folder,
      stdio: ["ignore", "pipe", "ignore"],
    });
    const gone = new Promise((done) => child.once("exit", done));
    await new Promise((done) => child.stdout.once("data", done));
    expect(await (await before.space("one"))?.left()).not.toEqual([]);
    await make().endLeft();
    await gone;
    expect(readdirSync(join(data, "spaces"))).toEqual([]);
    // The one that was killed finds its folder gone.
    await before.ended(place).catch(() => {});
  }, 30_000);
});
