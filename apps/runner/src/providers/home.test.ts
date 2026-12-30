// The home of a run, and what a tool is started with.
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import {
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import { afterAll, beforeAll, expect, it } from "vitest";
import { listModels } from "./models.ts";
import { prepareHome } from "./settings.ts";
import { createStartProgram } from "./start-program.ts";
import { createWorld, type World } from "./testing/harness.ts";
import { findTool, toolPrograms } from "./tools.ts";

let dir: string;
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "home-"));
});
afterAll(() => rm(dir, { recursive: true, force: true }));

it("starts a tool with exactly the environment the start function returns", async () => {
  const returned = {
    SHELL: "/made-up/shell",
    PATH: "/made-up/bin",
    HTTPS_PROXY: "http://127.0.0.1:1",
    NO_PROXY: "made-up.invalid",
    SSL_CERT_FILE: "/made-up/cert.pem",
  };
  const program = await createStartProgram({
    dir,
    tool: "claude",
    run: { id: "1", folder: dir, home: join(dir, "home") },
    launch: () => ({ command: "/usr/bin/env", args: [], env: returned }),
  });
  try {
    const { stdout } = await promisify(execFile)(program.path, ["--version"], {
      env: { PATH: "/usr/bin:/bin", SHELL: "/bin/sh", HTTPS_PROXY: "old" },
    });
    expect(
      Object.fromEntries(
        stdout
          .trim()
          .split("\n")
          .map((line) => line.split("=")),
      ),
    ).toEqual(returned);
  } finally {
    program.close();
  }
});

it("writes the settings of OpenCode and Codex", async () => {
  const beside = join(dir, "beside/api");
  await mkdir(beside, { recursive: true });
  await prepareHome("opencode", join(dir, "opencode"), dir, {
    reads: [beside],
  });
  const settings = JSON.parse(
    await readFile(
      join(dir, "opencode/.config/opencode/opencode.json"),
      "utf8",
    ),
  );
  expect(settings.permission.webfetch).toBe("deny");
  // Nothing is left that it would ask a person, who is not there.
  expect(settings.permission).toMatchObject({
    read: "allow",
    doom_loop: "deny",
  });
  // Everything outside is closed, but for what it is given to read.
  const outside = Object.entries(settings.permission.external_directory);
  expect(outside[0]).toEqual(["*", "deny"]);
  expect(outside).toContainEqual([join(beside, "*"), "allow"]);
  expect(outside.every(([path]) => path === "*" || path.includes(beside))).toBe(
    true,
  );
  await prepareHome("codex", join(dir, "codex"), dir);
  const config = await readFile(join(dir, "codex/.codex/config.toml"), "utf8");
  for (const feature of ["shell_snapshot", "in_app_browser", "computer_use"])
    expect(config).toContain(`${feature} = false`);
  expect(config).not.toContain("code_mode_host");
});

it("removes a home without following the links put into it", async () => {
  const world: World = await createWorld("pretend");
  const kept = join(world.root, "kept");
  const files = [
    join(kept, "Keychains/login.keychain-db"),
    join(kept, "auth.json"),
    join(kept, "opencode.db"),
  ];
  await mkdir(join(kept, "Keychains"), { recursive: true });
  for (const file of files) await writeFile(file, "made up");
  const links: [string, string][] = [
    ["Library/Keychains", join(kept, "Keychains")],
    [".codex/auth.json", join(kept, "auth.json")],
    [".local/share/opencode/opencode.db", join(kept, "opencode.db")],
  ];
  const homes = new Set<string>();
  try {
    await listModels(
      {
        ...world.around,
        // As a closed space does it: after the home is prepared.
        launch: async (tool, run, args, env) => {
          homes.add(run.home);
          for (const [name, target] of links) {
            const link = join(run.home, name);
            if (existsSync(link)) continue;
            await mkdir(dirname(link), { recursive: true });
            await symlink(target, link);
          }
          return world.around.launch(tool, run, args, env);
        },
      },
      "claude",
    );
    expect(homes.size).toBe(1);
    expect([...homes].filter((home) => existsSync(home))).toEqual([]);
    for (const file of files)
      await expect(readFile(file, "utf8")).resolves.toBe("made up");
  } finally {
    world.model.close();
  }
}, 30_000);

it("names the programs a tool must be able to start", async () => {
  const bin = join(dir, "bin");
  await mkdir(bin);
  await writeFile(join(bin, "codex"), "");
  await symlink(join(bin, "codex"), join(dir, "codex-link"));
  const real = async (name: string) =>
    (await toolPrograms(name as "codex", join(dir, "codex-link"))).map((path) =>
      path.slice(path.lastIndexOf("/bin/") + 1),
    );
  await expect(real("codex")).resolves.toEqual(["bin/codex"]);
  await writeFile(join(bin, "codex-code-mode-host"), "");
  await expect(real("codex")).resolves.toEqual([
    "bin/codex",
    "bin/codex-code-mode-host",
  ]);
  await expect(real("claude")).resolves.toEqual(["bin/codex"]);
});

it("finds the real program behind Codex from npm", async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), "npm-")));
  const codex = join(root, "lib/node_modules/@openai/codex");
  const inner = join(
    codex,
    `node_modules/@openai/codex-${process.platform}-${process.arch}`,
    "vendor/some-system/bin",
  );
  for (const dir of [join(codex, "bin"), inner, join(root, "bin")])
    await mkdir(dir, { recursive: true });
  for (const path of [join(codex, "bin/codex.js"), join(inner, "codex")])
    await writeFile(path, "", { mode: 0o755 });
  await symlink(join(codex, "bin/codex.js"), join(root, "bin/codex"));
  const env = { PATH: join(root, "bin") };
  expect(await findTool("codex", env, [])).toBe(join(inner, "codex"));
  await rm(root, { recursive: true });
});
