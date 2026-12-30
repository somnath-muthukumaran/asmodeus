import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { resultOf } from "../chat/start.ts";
import { NotReady } from "../sandbox/ready.ts";
import { type CheckOptions, createChecker } from "./check.ts";
import {
  createWorld,
  installed,
  program,
  type World,
} from "./testing/harness.ts";
import {
  findTool,
  installSteps,
  signedIn,
  signInCommands,
  toolKeys,
} from "./tools.ts";

// Only folders of the made-up world count, never those of the computer.
const find: typeof findTool = (tool, env) => findTool(tool, env, []);

let world: World;
beforeAll(async () => {
  world = await createWorld("pretend");
});
afterAll(() => world.model.close());

/** A tool that exists only for one test, with the given status command. */
async function stub(name: string, lines: string[], options: CheckOptions = {}) {
  const bin = join(world.root, name);
  await mkdir(bin);
  await program(join(bin, "claude"), lines);
  const around = {
    ...world.around,
    data: join(world.root, `${name}-data`),
    env: { ...world.around.env, PATH: `${bin}:/usr/bin:/bin` },
  };
  return { bin, around, checker: createChecker(around, { find, ...options }) };
}

const version = '[ "$1" = --version ] && { echo 1.2.3; exit 0; }';

it("says how to install a tool that is missing", async () => {
  const around = { ...world.around, env: { HOME: world.root, PATH: "" } };
  const checker = createChecker(around, { find });
  for (const tool of toolKeys)
    await expect(checker.check(tool)).resolves.toEqual({
      state: "not_installed",
      steps: [expect.stringMatching(/install/)],
    });
});

it("says how to sign in", async () => {
  const { checker } = await stub("out", [
    version,
    "echo '{\"loggedIn\": false}'",
    "exit 1",
  ]);
  await expect(checker.check("claude")).resolves.toEqual({
    state: "needs_sign_in",
    version: "1.2.3",
    command: "claude auth login",
  });
});

it("reports a tool that fails", async () => {
  const { checker } = await stub("broken", ["exit 1"]);
  await expect(checker.check("claude")).resolves.toEqual({
    state: "failed",
    reason: "`claude --version` ended with code 1.",
  });
});

it("reports a tool that hangs", async () => {
  const { checker } = await stub("hangs", [version, "sleep 30"], {
    // The same limit holds for the version, which a busy computer needs time for.
    statusLimit: 5000,
  });
  await expect(checker.check("claude")).resolves.toEqual({
    state: "failed",
    version: "1.2.3",
    reason: "`claude` could not say who is signed in.",
  });
}, 30_000);

it("keeps what a status command prints to itself", async () => {
  const private_ = ["someone@example.invalid", "sk-made-up-4471"];
  const logs = (["log", "warn", "error", "info", "debug"] as const).map(
    (name) => vi.spyOn(console, name),
  );
  const outputs = {
    good: [
      `echo '{"loggedIn": true, "email": "${private_[0]}", "key": "${private_[1]}"}'`,
    ],
    bad: [`echo '{"loggedIn": ${private_[0]} ${private_[1]}'`],
    crash: [`echo ${private_.join(" ")} >&2`, "exit 7"],
    gone: [`echo '{"loggedIn": false, "email": "${private_[0]}"}'`, "exit 1"],
  };
  const results = [];
  for (const [name, lines] of Object.entries(outputs)) {
    const { around, checker } = await stub(name, [version, ...lines], {
      spaceTest: async () => {
        throw new Error("No closed space.");
      },
    });
    results.push(await checker.check("claude"));
    const path = join(around.env.PATH.split(":")[0] as string, "claude");
    results.push(
      await signedIn("claude", path, { env: around.env, limit: 5000 }).catch(
        (error: Error) => error.stack,
      ),
    );
    const files = await readdir(around.data, { recursive: true });
    for (const file of files)
      results.push(await readFile(join(around.data, file), "utf8"));
  }
  const all = JSON.stringify([results, logs.map((spy) => spy.mock.calls)]);
  for (const text of private_) expect(all).not.toContain(text);
  expect(results).toContain(true);
  vi.restoreAllMocks();
}, 30_000);

it("tries the closed space before it gives a task", async () => {
  const seen = world.model.requests.length;
  const checker = createChecker(world.around, {
    find,
    spaceTest: async () => {
      throw new Error("The space is open.");
    },
  });
  await expect(checker.check("claude")).resolves.toEqual({
    state: "failed",
    version: "9.9.9",
    reason: "The space is open.",
  });
  expect(world.model.requests).toHaveLength(seen);
});

it("hands on what an administrator can do about the closed space", async () => {
  const checker = createChecker(world.around, {
    find,
    spaceTest: async () => {
      throw new NotReady({
        ready: false,
        reason: "Not allowed yet.",
        command: "sudo allow",
        why: "Once.",
      });
    },
  });
  const state = await checker.check("claude");
  expect(resultOf("claude", state)).toEqual({
    found: "failed",
    version: "9.9.9",
    reason: "Not allowed yet.",
    commands: ["sudo allow"],
    why: "Once.",
  });
});

it("says each state in the words of the app", () => {
  expect(resultOf("codex", { state: "not_installed", steps: ["x"] })).toEqual({
    found: "not_installed",
    commands: [...installSteps.codex, signInCommands.codex],
  });
  expect(
    resultOf("codex", { state: "needs_sign_in", version: "1", command: "c" }),
  ).toEqual({ found: "needs_sign_in", version: "1", commands: ["c"] });
  const model = { key: "m", name: "Model", about: "" };
  expect(
    resultOf("codex", { state: "works", version: "1", models: [model] }),
  ).toEqual({ found: "works", version: "1", models: ["Model"] });
});

it("lets a new version work only after it passed", async () => {
  const file = join(world.root, "version");
  await writeFile(file, "1.0.0");
  const { checker, around } = await stub("update", [
    `[ "$1" = --version ] && { cat '${file}'; exit 0; }`,
    `exec '${world.program}' "$@"`,
  ]);
  await expect(checker.mayWork("claude")).resolves.toBe(false);
  await expect(checker.check("claude")).resolves.toMatchObject({
    state: "works",
    version: "1.0.0",
  });
  await expect(checker.mayWork("claude")).resolves.toBe(true);
  const kept = await readFile(join(around.data, "checked.json"), "utf8");
  expect(Object.keys(JSON.parse(kept).claude)).toEqual(["version", "when"]);
  await writeFile(file, "1.1.0");
  await expect(checker.mayWork("claude")).resolves.toBe(false);
  await checker.check("claude");
  await expect(checker.mayWork("claude")).resolves.toBe(true);
}, 120_000);

// The real tools, with the made-up home and model and no sign-in.
for (const tool of toolKeys) {
  const there = (await installed(tool)) !== undefined;
  const title = there
    ? `${tool} itself`
    : `${tool} is not installed on this computer: NOT TESTED`;
  describe.skipIf(!there)(title, () => {
    let real: World;
    beforeAll(async () => {
      real = await createWorld(tool);
    });
    afterAll(() => real.model.close());
    const found = { find: async () => real.program };

    it("says that nobody is signed in", async () => {
      await expect(
        createChecker(real.around, found).check(tool),
      ).resolves.toMatchObject({ state: "needs_sign_in" });
    }, 120_000);

    it("lists its models and passes the tiny task", async () => {
      // No account exists here, so the answer about it is given.
      const checker = createChecker(real.around, {
        ...found,
        signedIn: async () => true,
      });
      const state = await checker.check(tool);
      expect(state).toMatchObject({ state: "works" });
      if (state.state !== "works") return;
      expect(state.models.length).toBeGreaterThan(0);
      if (tool === "opencode")
        expect(state.models.map((model) => model.key)).toContain(
          "fake/made-up",
        );
      await expect(checker.mayWork(tool)).resolves.toBe(true);
    }, 120_000);
  });
}
