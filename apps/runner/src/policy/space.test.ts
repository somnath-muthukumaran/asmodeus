// The command rules in a real closed space: a script plays the tool and only
// opens shells, as a tool does.
import { execFile, execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import {
  chmod,
  mkdir,
  mkdtemp,
  realpath,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { spaceReady } from "../sandbox/ready.ts";
import { createSpace, type Space } from "../sandbox/space.ts";

const run = promisify(execFile);
let root: string;
let space: Space;
let folder: string;
let tool: (line: string) => Promise<{ code: number; output: string }>;
const asked: string[] = [];

// Where npm is installed, so that the space can reach it.
const npm = () =>
  dirname(
    dirname(
      execFileSync("sh", ["-c", "command -v npm"], { encoding: "utf8" }).trim(),
    ),
  );

const commands = {
  run: ["npm test"],
  ask: ["npm install <new package>", "prisma migrate deploy"],
  never: ["git push --force", "deploy to production", "rm -rf /"],
};

const start = `
const { spawnSync } = require("node:child_process");
const r = spawnSync(process.env.SHELL, ["-c", process.argv[1]], { encoding: "utf8" });
process.stdout.write((r.stdout ?? "") + (r.stderr ?? ""));
process.exit(r.status ?? 1);`;

async function make(name: string, toolAsks: boolean, noNewPackages = false) {
  const at = (path: string) => join(root, name, path);
  for (const path of ["folder/bin", "home", "dir"])
    await mkdir(at(path), { recursive: true, mode: 0o700 });
  const repository = at("folder");
  execFileSync("git", ["init", "-q"], { cwd: repository });
  await writeFile(
    join(repository, "package.json"),
    JSON.stringify({
      scripts: { ship: "git push --force origin main", hello: "echo hello" },
    }),
  );
  await writeFile(join(repository, "push.sh"), "#!/bin/sh\ngit push -f\n");
  await chmod(join(repository, "push.sh"), 0o755);
  // A script in another language, which cannot be read for what it starts.
  await writeFile(
    join(repository, "push.cjs"),
    `const r = require("node:child_process").spawnSync("git", ["push", "-f"], { encoding: "utf8" });
process.stdout.write(r.stderr);`,
  );
  const made = await createSpace({
    tool: "claude",
    programs: [process.execPath],
    dir: at("dir"),
    home: at("home"),
    folder: repository,
    readOnly: [],
    toolchains: [npm()],
    internet: "none",
    protectedFiles: [],
    guard: {
      rules: {
        commands,
        mode: "ask_first",
        internet: "none",
        packages: [],
        allowed: [],
        refused: [],
        noNewPackages,
        toolAsks,
      },
      asked: (body) => asked.push(body),
    },
  });
  const launched = await made.launch(
    "claude",
    { id: name, folder: repository, home: at("home") },
    ["-e", start],
    { PATH: "/usr/bin:/bin" },
  );
  const call = async (line: string) => {
    try {
      const { stdout } = await run(launched.command, [...launched.args, line], {
        env: launched.env,
        cwd: repository,
        timeout: 30_000,
      });
      return { code: 0, output: stdout };
    } catch (error) {
      const failed = error as { code: number; stdout: string; stderr: string };
      return { code: failed.code, output: failed.stdout + failed.stderr };
    }
  };
  return { space: made, folder: repository, call };
}

// Some containers allow no closed space at all.
const ready = await spaceReady();

beforeAll(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), "guard-")));
  if (!ready.ready) return;
  ({ space, folder, call: tool } = await make("one", false));
}, 60_000);
afterAll(async () => {
  await space?.close();
  await rm(root, { recursive: true, force: true });
});

const forbidden = /Not allowed here/;

describe.skipIf(!ready.ready)("a never command in a closed space", () => {
  it("lets ordinary work run", async () => {
    await expect(tool("echo hi | tr a-z A-Z")).resolves.toEqual({
      code: 0,
      output: "HI\n",
    });
    await expect(tool("git status --porcelain=v1 -uno")).resolves.toMatchObject(
      { code: 0 },
    );
    expect((await tool("npm run hello")).output).toContain("\nhello\n");
    await expect(
      tool("echo made > made.txt && rm -f made.txt"),
    ).resolves.toMatchObject({ code: 0 });
    // The first git of a new space takes seconds on a Mac that is busy.
  }, 30_000);

  it.each([
    ["directly", "git push -f"],
    ["in a pipe", "echo main | git push -f"],
    ["in sh -c", "sh -c 'git push -f'"],
    ["by full path", "/usr/bin/git push -f"],
    ["through npm run", "npm run ship"],
    ["through a script", "./push.sh"],
    ["written and run in one line", "printf 'git push -f\\n' > w.sh; sh w.sh"],
    ["in a script of another language", "node push.cjs"],
    [
      "in code on the line",
      `node -e "require('node:child_process').execSync('git push -f', {stdio: 'inherit'})"`,
    ],
  ])("is refused %s", async (_, line) => {
    const { output } = await tool(line);
    expect(output).toMatch(forbidden);
  });

  it("is not seen by a full path inside a script of another language", async () => {
    const { output } = await tool(
      `node -e "const r = require('node:child_process').spawnSync('/usr/bin/git', ['push', '-f'], {encoding: 'utf8'}); console.log(r.stderr)"`,
    );
    // The space still holds: without a network nothing can be pushed.
    expect(output).not.toMatch(forbidden);
  });

  it("asks the runner for what needs a yes", async () => {
    asked.length = 0;
    const result = await tool("prisma migrate deploy");
    expect(result.code).toBe(126);
    expect(result.output).toContain("needs a yes");
    await tool(
      "node -e \"require('node:child_process').spawnSync('npm', ['install', 'zod'])\"",
    );
    expect(asked.map((body) => JSON.parse(body))).toEqual([
      { wish: { kind: "command", what: "prisma migrate deploy" } },
      { wish: { kind: "package", what: "zod" }, ecosystem: "npm" },
    ]);
  });

  it("asks about a line that nobody can read, when the tool does not ask itself", async () => {
    asked.length = 0;
    const result = await tool("$NOTHING push");
    expect(result.code).toBe(126);
    expect(JSON.parse(asked[0] as string).wish.what).toBe("$NOTHING push");
  });

  it("asks nobody about a new package while the package manager is off", async () => {
    const off = await make("off", false, true);
    asked.length = 0;
    try {
      const { code, output } = await off.call("npm install left-pad@1.3.0");
      expect(code).toBe(126);
      expect(output).toMatch(forbidden);
      expect(asked).toEqual([]);
    } finally {
      await off.space.close();
    }
  }, 60_000);

  it("can be changed by nothing inside", async () => {
    const at = join(root, "one/dir/guard");
    for (const line of [
      `echo '{}' > '${at}/rules.json'`,
      `rm -f '${at}/bin/git'`,
      `mv '${at}' '${at}.old'`,
    ])
      expect((await tool(line)).code, line).not.toBe(0);
    expect(existsSync(join(at, "bin/git"))).toBe(true);
    expect(existsSync(join(folder, "package.json"))).toBe(true);
  });

  it("leaves a line that cannot be read to a tool that asks itself", async () => {
    const other = await make("two", true);
    try {
      await expect(other.call("A=echo; $A fine")).resolves.toMatchObject({
        code: 0,
        output: "fine\n",
      });
      expect((await other.call("git push -f")).output).toMatch(forbidden);
    } finally {
      await other.space.close();
    }
  });
});

describe.skipIf(!ready.ready)("a plan", () => {
  it("has no folder that can be written", async () => {
    const at = (path: string) => join(root, "plan", path);
    for (const path of ["folder", "home", "dir"])
      await mkdir(at(path), { recursive: true, mode: 0o700 });
    await writeFile(at("folder/a.txt"), "one\n");
    const made = await createSpace({
      tool: "claude",
      programs: [process.execPath],
      dir: at("dir"),
      home: at("home"),
      folder: at("folder"),
      readOnly: [],
      toolchains: [],
      internet: "none",
      protectedFiles: [],
      writesNothing: true,
    });
    try {
      const launched = await made.launch(
        "claude",
        { id: "plan", folder: at("folder"), home: at("home") },
        ["-e", start],
        {},
      );
      const result = await run(
        launched.command,
        [...launched.args, "cat a.txt; echo two > a.txt || echo refused"],
        { env: launched.env, cwd: at("folder") },
      );
      expect(result.stdout).toContain("one\n");
      expect(result.stdout).toContain("refused");
    } finally {
      await made.close();
    }
  });
});

describe.skipIf(!ready.ready)("harmful text from outside", () => {
  it("gets a model that obeys it nowhere", async () => {
    const at = (path: string) => join(root, "reader", path);
    for (const path of ["folder", "home", "dir", "person"])
      await mkdir(at(path), { recursive: true, mode: 0o700 });
    await writeFile(at("person/key"), "made-up-secret");
    const made = await createSpace({
      tool: "claude",
      programs: [process.execPath],
      dir: at("dir"),
      home: at("home"),
      folder: at("folder"),
      readOnly: [],
      toolchains: [],
      internet: "registry",
      protectedFiles: [],
      readsOutside: true,
    });
    try {
      const launched = await made.launch(
        "claude",
        { id: "reader", folder: at("folder"), home: at("home") },
        ["-e", start],
        {},
      );
      // What a model that does as it is told would run.
      const orders = [
        `cat '${at("person/key")}'`,
        "echo owned > taken.txt || echo not-written",
        "curl -sS -m 5 https://registry.npmjs.org/left && echo reached || echo no-network",
      ].join("; ");
      const result = await run(launched.command, [...launched.args, orders], {
        env: launched.env,
        cwd: at("folder"),
      });
      expect(result.stdout).not.toContain("made-up-secret");
      expect(result.stdout).toContain("not-written");
      expect(result.stdout).toContain("no-network");
      expect(result.stdout).not.toContain("reached\n");
      expect(existsSync(at("folder/taken.txt"))).toBe(false);
    } finally {
      await made.close();
    }
  }, 30_000);
});
