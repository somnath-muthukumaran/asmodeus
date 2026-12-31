import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { JobMaterial, Journey, Repository } from "@asmodeus/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { material } from "../briefing/testing.ts";
import { nodeFolder } from "../computer.ts";
import { spaceReady } from "../sandbox/ready.ts";
import { createGit } from "./git.ts";
import {
  type Asked,
  carries,
  createProof,
  failingTests,
  noTestCommand,
  nothing,
  type Ran,
  says,
} from "./proof.ts";

// Commands only run in a closed space, which is not possible everywhere.
const ready = await spaceReady();
const runs = it.skipIf(!ready.ready);

let root: string;
let count = 0;
beforeAll(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), "jobs-proof-")));
});
afterAll(() => rm(root, { recursive: true, force: true }));

/** A repository, the runner's copy of it, and the proof on it. */
async function setup(
  files: Record<string, string>,
  once?: (asked: Asked) => Promise<Ran>,
  more: Partial<JobMaterial> = {},
  command?: number,
  server: Record<string, unknown> = {},
) {
  const at = join(root, `${++count}`);
  const place = join(at, "person");
  const data = join(at, "runner");
  await mkdir(place, { recursive: true });
  await mkdir(data, { recursive: true });
  const run = (...args: string[]) =>
    execFileSync(
      "git",
      ["-c", "user.name=T", "-c", "user.email=t@t.test", ...args],
      { cwd: place, encoding: "utf8" },
    ).trim();
  run("init", "-q", "-b", "main");
  const git = createGit({ data });
  const source = {
    id: "web",
    name: "web",
    place,
    mainBranch: "main",
    protectedFiles: [],
  };
  const commit = async (files: Record<string, string>) => {
    for (const [path, text] of Object.entries(files)) {
      await mkdir(dirname(join(place, path)), { recursive: true });
      await writeFile(join(place, path), text);
    }
    run("add", "-A");
    run("commit", "-q", "--allow-empty", "-m", "Work");
    return git.main(source);
  };
  const base = await commit(files);
  const own = {
    id: "web",
    name: "web",
    commands: { test: "node --test" },
  } as unknown as Repository;
  const given = material({ repositories: [own], ...more });
  const proof = createProof({
    data,
    env: process.env,
    git,
    server: { material: async () => given, ...server } as never,
    pictureTime: 300,
    toolchains: async () => [await nodeFolder()],
    repository: async () => source,
    ...(once ? { once } : {}),
    ...(command ? { limits: { command } } : {}),
  });
  const asked = (commit: string): Asked => ({
    dir: join(at, "job"),
    material: given,
    own,
    all: [{ repository: own, commit }],
    changed: [own.id],
    base,
    signal: new AbortController().signal,
  });
  return { at, data, git, base, own, proof, commit, asked };
}

const add = (sign: string) => `exports.add = (a, b) => a ${sign} b;\n`;
const test = (name: string, body: string) =>
  `require("node:test")("${name}", () => { ${body} });\n`;
const sums = test(
  "add gives the sum",
  'require("node:assert").equal(require("../add.js").add(2, 2), 4);',
);
const breaks = (name: string) => test(name, "throw new Error('broken');");
const newTest = [{ file: "test/add.test.js", failsWith: "add gives the sum" }];

describe("the reason a test names", () => {
  const output =
    '→ Unable to find an element with the role "button" and name `/^double$/i`\n  expected 25';
  it.each([
    ['role "button" and name /^double$/i', true],
    ["role 'button'\n  and name `/^double$/i`", true],
    ["expected 25", true],
    ["name double expected 2", false],
    ['role "link" and name /^double$/i', false],
    ["`", true],
    ["***", false],
  ])("%j is in the output: %s", (words, found) => {
    expect(says(output, words)).toBe(found);
  });
});

describe("several repositories", () => {
  const openapi = (field: string) =>
    `paths:\n  /total:\n    get:\n      responses:\n        200:\n          content:\n            application/json:\n              schema:\n                properties:\n                  ${field}: { type: integer, minimum: 42 }\n`;
  const calls = `require("node:test")("total", async () => {
    const got = await (await fetch(process.env.BILLING + "/total")).json();
    require("node:assert").equal(got.total, 42);
  });
`;
  /** A web app that calls a service whose language is not here. */
  async function two() {
    const recipe = {
      parts: [
        {
          repositoryId: "billing",
          kind: "opens",
          settings: [],
          start: "a-language-that-is-not-here",
          tests: "exit 9",
        },
        {
          repositoryId: "web",
          kind: "tests_only",
          settings: [],
          tests: "node --test",
          needs: [{ repositoryId: "billing", setting: "BILLING" }],
        },
      ],
    };
    const agreements = [
      {
        fromRepositoryId: "web",
        toRepositoryId: "billing",
        kind: "openapi",
        file: "openapi.yaml",
      },
    ];
    const w = await setup({ "test/total.test.js": calls }, undefined, {
      recipe,
      agreements,
    } as unknown as Partial<JobMaterial>);
    const place = join(w.at, "billing");
    await mkdir(place);
    const run = (...args: string[]) =>
      execFileSync(
        "git",
        ["-c", "user.name=T", "-c", "user.email=t@t.test", ...args],
        { cwd: place, encoding: "utf8" },
      ).trim();
    run("init", "-q", "-b", "main");
    const source = {
      id: "billing",
      name: "billing",
      place,
      mainBranch: "main",
      protectedFiles: [],
    };
    const commit = async (field: string) => {
      await writeFile(join(place, "openapi.yaml"), openapi(field));
      run("add", "-A");
      run("commit", "-qm", "Work");
      return w.git.main(source);
    };
    const billing = { id: "billing", name: "billing", commands: {} };
    return { ...w, source, commit, billing: billing as unknown as Repository };
  }

  runs(
    "are tested with the description of a service that cannot run",
    async () => {
      const w = await two();
      const asked = { ...w.asked(w.base), dir: join(w.data, "job") };
      asked.all.push({
        repository: w.billing,
        commit: await w.commit("total"),
      });
      const passed = await w.proof.judge(asked);
      expect(passed).toMatchObject({
        outcome: "passed",
        standIns: ["billing"],
      });
      // Also when the result was kept.
      expect(await w.proof.judge(asked)).toEqual(passed);
      // What the ticket changed is never made up.
      const real = await w.proof.judge({
        ...asked,
        changed: ["web", "billing"],
      });
      expect(real.outcome).toBe("failed");
      expect(real.standIns).toBeUndefined();
      expect(real.failure?.happened).toContain("billing, at start");
    },
    60_000,
  );

  it("hear what a build takes away from them", async () => {
    const w = await two();
    const before = await w.commit("total");
    const after = await w.commit("sum");
    const proof = createProof({
      data: w.data,
      env: process.env,
      git: w.git,
      server: {
        material: async () =>
          material({
            repositories: [w.own, w.billing],
            agreements: [
              {
                fromRepositoryId: "web",
                toRepositoryId: "billing",
                kind: "openapi",
                file: "openapi.yaml",
              },
            ] as unknown as JobMaterial["agreements"],
          }),
      } as never,
      repository: async (id) =>
        id === "billing"
          ? w.source
          : {
              ...w.source,
              id: "web",
              name: "web",
              place: join(w.at, "person"),
            },
    });
    const said = await proof.breaks(
      { jobId: "j", token: "t" },
      {
        repositoryId: "billing",
        commit: after,
        starts: [{ repositoryId: "billing", commit: before }],
      },
      join(w.at, "job"),
      new AbortController().signal,
    );
    expect(said).toHaveLength(1);
    expect(said[0]).toMatch(/web/);
    expect(said[0]).toMatch(/total/);
  });
});

describe("tests on a commit", () => {
  runs(
    "prove a new test: it fails before the change and passes after it",
    async () => {
      const w = await setup({ "add.js": add("-") });
      const commit = await w.commit({
        "add.js": add("+"),
        "test/add.test.js": sums,
      });
      const run = await w.proof.newTests({
        ...w.asked(commit),
        newTests: newTest,
      });
      expect(run).toMatchObject({ outcome: "passed", commit });
    },
    60_000,
  );

  // The button of the first round is not there at the start of the ticket, so
  // compared with that the test would fail for another reason.
  runs(
    "prove the test of a change on the code that a person had tried",
    async () => {
      const more: Partial<JobMaterial> = { needsTest: true };
      const w = await setup({ "add.js": "" }, undefined, more);
      const tried = await w.commit({
        "add.js": add("-"),
        "test/add.test.js": sums,
      });
      const change = test(
        "adds up",
        `const add = require("../add.js").add;
         if (!add) throw new Error("there is no add");
         if (add(2, 2) !== 4) throw new Error("does not add up");`,
      );
      const commit = await w.commit({
        "add.js": add("+"),
        "test/add.test.js": change,
      });
      const prove = async () => {
        const [run] = await w.proof.prove(
          { jobId: "j", token: "t" },
          {
            repositoryId: "web",
            commit,
            stage: "build",
            starts: [{ repositoryId: "web", commit: w.base }],
            newTests: [
              { file: "test/add.test.js", failsWith: "does not add up" },
            ],
          },
          join(w.at, "job"),
          new AbortController().signal,
        );
        return run;
      };
      expect((await prove())?.failure?.happened).toContain("another reason");
      w.asked(commit).material.tried = [{ repositoryId: "web", commit: tried }];
      expect(await prove()).toMatchObject({ outcome: "passed", commit });
    },
    60_000,
  );

  runs(
    "refuse a new test that already passes without the change",
    async () => {
      const w = await setup({ "add.js": add("+") });
      const commit = await w.commit({ "test/add.test.js": sums });
      const run = await w.proof.newTests({
        ...w.asked(commit),
        newTests: newTest,
      });
      expect(run.failure).toMatchObject({
        check: "New tests fail before the change",
        happened: "They already pass without it.",
      });
    },
    60_000,
  );

  runs(
    "refuse a new test that fails for another reason",
    async () => {
      const w = await setup({ "add.js": add("-") });
      const commit = await w.commit({ "test/add.test.js": sums });
      const run = await w.proof.newTests({
        ...w.asked(commit),
        newTests: [
          { file: "./test/add.test.js", failsWith: "no rate for this country" },
        ],
      });
      expect(run.failure?.happened).toBe(
        "They failed for another reason than “no rate for this country”.",
      );
      expect(run.failure?.log).toContain("add gives the sum");
    },
    60_000,
  );

  runs(
    "name a failing test with its log, and leave out what fails on main",
    async () => {
      const w = await setup({ "test/old.test.js": breaks("an old one") });
      const only = await w.commit({ "a.txt": "x\n" });
      expect(await w.proof.judge(w.asked(only))).toMatchObject({
        outcome: "passed",
        known: ["an old one"],
      });
      const commit = await w.commit({
        "test/new.test.js": breaks("a new one"),
      });
      const run = await w.proof.judge(w.asked(commit));
      expect(run).toMatchObject({ outcome: "failed", known: ["an old one"] });
      expect(run.failure).toMatchObject({
        check: "Tests",
        expected: "Every test passes.",
        happened: "These tests fail: a new one.",
        tried: [],
      });
      expect(run.failure?.log).toContain("broken");
    },
    120_000,
  );
});

const failing = (...names: string[]): Ran => ({
  outcome: "failed",
  happened: "“t” ended with code 1.",
  names,
  log: names.map((n) => `not ok 1 - ${n}`).join("\n") || "boom",
  command: "t",
});
const passing: Ran = { outcome: "passed" };

/** The proof with runs that are made up, one list for each commit. */
async function played(
  runs: (commit: "change" | "base", time: number) => Ran,
  more: Partial<JobMaterial> = {},
) {
  const times = { change: 0, base: 0 };
  const w = await setup(
    { "a.txt": "one\n" },
    async (asked) => {
      const which = asked.all[0]?.commit === asked.base ? "base" : "change";
      return runs(which, times[which]++);
    },
    more,
  );
  const commit = await w.commit({ "a.txt": "two\n" });
  return { ...w, times, commit, judge: () => w.proof.judge(w.asked(commit)) };
}

describe("what a failed run means", () => {
  it("is not run twice more when the first run passes", async () => {
    const w = await played(() => passing);
    expect((await w.judge()).outcome).toBe("passed");
    expect(w.times).toEqual({ change: 1, base: 0 });
  });

  it("does not count a test that fails only sometimes", async () => {
    const w = await played((_, time) => (time ? passing : failing("flaky")));
    expect(await w.judge()).toMatchObject({
      outcome: "passed",
      unreliable: ["flaky"],
    });
    const nameless = await played((_, time) => (time ? passing : failing()));
    expect(await nameless.judge()).toMatchObject({ unreliable: ["t"] });
  });

  it("counts only what fails in every run", async () => {
    const w = await played((which, time) =>
      which === "base" ? passing : failing("always", `once ${time}`),
    );
    expect(await w.judge()).toMatchObject({
      outcome: "failed",
      unreliable: ["once 0", "once 1", "once 2"],
      failure: { happened: "These tests fail: always." },
    });
    expect(w.times).toEqual({ change: 3, base: 1 });
  });

  it("knows no test by name when a run names none", async () => {
    const w = await played((_, time) => (time ? failing() : failing("a")));
    expect(await w.judge()).toMatchObject({
      outcome: "failed",
      known: [],
      unreliable: [],
      failure: {
        happened:
          "“t” ended with code 1. The main branch already failed as well, and the output names no tests.",
      },
    });
  });

  it("says when there is nothing to run", async () => {
    const none = await played(() => ({ outcome: "nothing" }));
    expect(await none.judge()).toMatchObject({
      outcome: "not_run",
      reason: nothing,
    });
    const built = await played(() => ({ outcome: "built" }));
    expect(await built.judge()).toMatchObject({
      outcome: "not_run",
      reason: noTestCommand,
    });
  });

  it("is kept with the commit, and not run a second time", async () => {
    const w = await played((which) =>
      which === "base" ? passing : failing("a"),
    );
    const first = await w.judge();
    expect(await w.judge()).toEqual(first);
    expect(w.times).toEqual({ change: 3, base: 1 });
    expect(readdirSync(join(w.data, "proof"))).toHaveLength(2);
  });

  it("keeps nothing of an install that failed or a run that did not end", async () => {
    for (const how of [{ installs: true }, { late: true }]) {
      const w = await played(() => ({ ...failing(), ...how }) as Ran);
      await w.judge();
      expect(existsSync(join(w.data, "proof"))).toBe(false);
    }
  });

  it("keeps nothing of a run that was aborted", async () => {
    const stop = new AbortController();
    const w = await played(() => {
      stop.abort();
      return passing;
    });
    await expect(
      w.proof.judge({ ...w.asked(w.commit), signal: stop.signal }),
    ).rejects.toThrow();
    expect(existsSync(join(w.data, "proof"))).toBe(false);
  });

  it("covers a key before it is kept", async () => {
    const key = "sk-abcdefghijklmnopqrstuvwxyz";
    const w = await played(() => failing(`uses ${key}`));
    expect(JSON.stringify(await w.judge())).not.toContain(key);
    for (const name of readdirSync(join(w.data, "proof")))
      expect(readFileSync(join(w.data, "proof", name), "utf8")).not.toContain(
        key,
      );
  });
});

describe("a journey through the app", () => {
  const way = (more: Partial<Journey>): { journeys: Journey[] } => ({
    journeys: [
      {
        mark: "Journey IDEA-7 J1",
        text: "Pay",
        writes: false,
        holds: false,
        ...more,
      },
    ],
  });
  const name = "Journey IDEA-7 J1: pay";

  it.each([
    ["src/way.test.ts > Journey IDEA-7 J1: pay > step 2", true],
    ["TestJourneyIDEA7J1/pay", true],
    ["tests/test_way.py::test_journey_idea_7_j1_pay", true],
    ["Journey IDEA-7 J12: look", false],
    ["Journey IDEA-71 J1: look", false],
    ["Journey: pay", false],
  ])("is found in %s: %s", (given, found) => {
    expect(carries(given, "Journey IDEA-7 J1")).toBe(found);
  });

  it("may fail while another ticket still builds a part of it", async () => {
    const only = (which: string) =>
      which === "base" ? passing : failing(name);
    const waits = await played(only, way({ holds: false }));
    expect(await waits.judge()).toMatchObject({
      outcome: "passed",
      known: [name],
    });
    const beside = await played(
      (which) => (which === "base" ? passing : failing(name, "own")),
      way({ holds: false }),
    );
    expect((await beside.judge()).failure?.happened).toBe(
      "These tests fail: own.",
    );
  });

  it("has to work at the end, also when it already failed on main", async () => {
    const w = await played(() => failing(name, "old"), way({ holds: true }));
    expect(await w.judge()).toMatchObject({
      outcome: "failed",
      known: ["old"],
      failure: { happened: `These tests fail: ${name}.` },
    });
  });

  it("needs a test that code can find by its name", async () => {
    const prove = async (named: string) => {
      const w = await setup(
        { "a.txt": "one\n" },
        async (asked) =>
          asked.all[0]?.commit === w.base ? passing : failing(named),
        way({ writes: true, holds: true }),
      );
      const commit = await w.commit({ "way.test.js": "x\n" });
      return w.proof.newTests({
        ...w.asked(commit),
        newTests: [{ file: "way.test.js", failsWith: named }],
        testsOnly: true,
      });
    };
    expect((await prove(name)).outcome).toBe("passed");
    expect((await prove("pays")).failure).toMatchObject({
      check: "Tests of the journeys",
      happened: "No failing test has this in its name: “Journey IDEA-7 J1”.",
    });
  });
});

describe("what the runner saw of a job", () => {
  const prove = async (
    more: Partial<JobMaterial>,
    work: { noTest?: string; putBack?: string[] },
    ran: Ran = passing,
  ) => {
    const w = await played(() => ran, more);
    const [run] = await w.proof.prove(
      { jobId: "j", token: "t" },
      {
        repositoryId: "web",
        commit: w.commit,
        stage: "build",
        starts: [{ repositoryId: "web", commit: w.base }],
        ...work,
      },
      join(w.at, "job"),
      new AbortController().signal,
    );
    return run;
  };

  it("asks a build for a new test or a reason", async () => {
    expect((await prove({ needsTest: true }, {}))?.failure).toMatchObject({
      check: "New tests",
      happened: "Neither was handed in.",
    });
    const given = await prove({ needsTest: true }, { noTest: "A colour" });
    expect(given?.outcome).toBe("passed");
  });

  it("says when tests that were changed were put back", async () => {
    const run = await prove({}, { putBack: ["a.test.js"] }, failing("a"));
    // It fails on the start as well, so it is known and nothing is wrong.
    expect(run?.outcome).toBe("passed");
    const broken = await prove({}, { putBack: ["a.test.js"] }, {
      ...failing(),
      outcome: "failed",
    } as Ran);
    expect(broken?.failure?.happened).toContain(
      "before the code: a.test.js. This was put back.",
    );
  });
});

describe("the base of a new product", () => {
  const program = {
    "package.json": JSON.stringify({
      name: "notes",
      bin: "notes.js",
      scripts: { test: "node --test" },
    }),
    "notes.js": 'console.log("notes: keeps short notes");\n',
    "notes.test.js": test("says what it is", ""),
  };
  const prove = async (
    files: Record<string, string>,
    once?: (asked: Asked) => Promise<Ran>,
  ) => {
    const w = await setup({ "README.md": "# Notes\n" }, once, { base: true });
    const commit = await w.commit(files);
    const [run] = await w.proof.prove(
      { jobId: "j", token: "t" },
      {
        repositoryId: "web",
        commit,
        stage: "build",
        starts: [{ repositoryId: "web", commit: w.base }],
      },
      join(w.data, "job"),
      new AbortController().signal,
    );
    return { ...w, commit, run };
  };

  it("is run as its files say, and gets its rules from them", async () => {
    let seen: Asked | undefined;
    const { run, git, commit } = await prove(program, async (asked) => {
      seen = asked;
      return passing;
    });
    expect(run).toMatchObject({
      outcome: "passed",
      languages: ["JavaScript"],
      recipe: {
        kind: "command",
        start: "node notes.js --help",
        test: "npm test",
      },
    });
    expect(seen?.material.recipe?.parts).toMatchObject([
      { repositoryId: "web", kind: "command", tests: "npm test" },
    ]);
    // The rules are one commit on top of the work, and the tests ran on it.
    expect(run?.commit).not.toBe(commit);
    expect(seen?.all[0]?.commit).toBe(run?.commit);
    expect(await git.isIn("web", commit, run?.commit as string)).toBe(true);
    const rules = await git.read("web", run?.commit as string, "AGENTS.md");
    expect(rules).toContain("- Start: `node notes.js --help`");
    expect(rules).toContain("- Test: `npm run test`");
  });

  it("gives the same commit when it is proved again", async () => {
    const w = await prove(program, async () => passing);
    const add = () =>
      w.git.withFile("web", w.commit, "AGENTS.md", "Rules\n", "Add rules\n");
    const first = await add();
    // What a runner leaves that was killed in the middle.
    const index = `web.${w.commit}.index`;
    for (const name of [index, `${index}.lock`])
      await writeFile(join(w.data, "repositories", name), "half");
    expect(await add()).toBe(first);
  });

  it("goes back when nothing starts it, or nothing tests it", async () => {
    const never = async () => {
      throw new Error("It was run.");
    };
    const { run: still } = await prove({ "notes.txt": "a" }, never);
    expect(still?.failure).toMatchObject({ check: "Start" });
    const { "notes.test.js": _, ...untested } = program;
    const { run } = await prove(
      {
        ...untested,
        "package.json": JSON.stringify({ name: "notes", bin: "notes.js" }),
      },
      never,
    );
    expect(run?.failure).toMatchObject({ check: "Tests" });
  });

  it("is not excused because nothing was there before", async () => {
    const { run } = await prove(program, async () => failing("a", "b"));
    expect(run).toMatchObject({ outcome: "failed", known: [] });
    expect(run?.failure?.happened).toBe("These tests fail: a, b.");
    const { run: built } = await prove(program, async () => ({
      outcome: "built",
    }));
    expect(built?.outcome).toBe("failed");
  });

  runs("really runs, in a closed space", async () => {
    const { "package.json": _, ...rest } = program;
    // Nothing to install, so that no registry is needed.
    const manifest = JSON.stringify({
      name: "notes",
      bin: "notes.js",
      scripts: { test: "node --test" },
    });
    const good = await prove({ ...rest, "package.json": manifest });
    expect(good.run?.failure).toBeUndefined();
    expect(good.run?.outcome).toBe("passed");
    const bad = await prove({
      ...rest,
      "package.json": manifest,
      "notes.js": "process.exit(3);\n",
    });
    expect(bad.run?.failure?.happened).toBe(
      "A part of the app ended with an error.",
    );
  });
});

describe("names of failing tests", () => {
  const esc = String.fromCharCode(27);
  it.each([
    [
      "Go",
      "--- FAIL: TestSum (0.00s)\n    --- FAIL: TestSum/two (0.00s)\nFAIL\tpkg\t0.1s",
      ["TestSum", "TestSum/two"],
    ],
    [
      "Vitest",
      ` ${esc}[31m×${esc}[39m adds 5ms\n FAIL  src/a.test.ts > sum > adds\n${esc}[31m FAIL ${esc}[39m src/a.test.ts > sum > adds`,
      ["src/a.test.ts > sum > adds"],
    ],
    ["Jest", "  ✕ adds (3 ms)\n  ● sum › adds\n  ● Console", ["sum › adds"]],
    [
      "pytest",
      "FAILED tests/test_a.py::test_sum - assert 1 == 2\nFAILED tests/test_a.py::test_x[a b]",
      ["tests/test_a.py::test_sum", "tests/test_a.py::test_x[a b]"],
    ],
    [
      "TAP and Node",
      "not ok 1 - adds\n    not ok 2 - takes away # time=3ms\nnot ok 3 - later # TODO\n✖ adds (0.5ms)\n✖ failing tests:",
      ["adds", "takes away"],
    ],
    [
      "Cargo",
      "test sum::adds ... FAILED\ntest sum::takes ... ok",
      ["sum::adds"],
    ],
    ["none", "3 errors\n✖ 3 problems (3 errors, 0 warnings)", []],
  ])("are read from the output of %s", (_, output, names) => {
    expect(failingTests(output)).toEqual(names);
  });

  it("are not compared when there are too many", () => {
    const some = (length: number) =>
      failingTests(
        Array.from({ length }, (_, i) => `not ok ${i} - t${i}`).join("\n"),
      );
    expect(some(300)).toHaveLength(300);
    expect(some(5001)).toEqual([]);
  });
});

describe("a failure that must not hide behind a known one", () => {
  it("counts when each run fails for something else", async () => {
    const w = await played((which, time) =>
      which === "base" ? failing("old") : failing("old", `at ${time}`),
    );
    expect(await w.judge()).toMatchObject({
      outcome: "failed",
      known: ["old"],
      unreliable: [],
      failure: { happened: "These tests fail: at 0, at 1, at 2." },
    });
  });

  it("does not block when one run had only known failures", async () => {
    const w = await played((which, time) =>
      which === "change" && time === 0 ? failing("old", "x") : failing("old"),
    );
    expect(await w.judge()).toMatchObject({
      outcome: "passed",
      known: ["old"],
      unreliable: ["x"],
    });
  });

  it("does not call an install unreliable", async () => {
    const w = await played((_, time) =>
      time ? passing : ({ ...failing(), installs: true } as Ran),
    );
    expect(await w.judge()).toMatchObject({
      outcome: "passed",
      unreliable: [],
    });
  });

  it("is no proof that a new test failed before the change", async () => {
    const w = await setup({ "a.txt": "one\n" }, async () => failing("old"));
    const commit = await w.commit({ "new.test.js": "x\n" });
    const run = await w.proof.newTests({
      ...w.asked(commit),
      newTests: [{ file: "new.test.js", failsWith: "old" }],
    });
    expect(run.failure?.happened).toContain("They already pass without it.");
  });

  it("says when the step for tests built the change too", async () => {
    const w = await setup({ "a.txt": "one\n" }, async () => passing);
    const commit = await w.commit({ "new.test.js": "x\n", "a.txt": "two\n" });
    const run = await w.proof.newTests({
      ...w.asked(commit),
      newTests: [{ file: "new.test.js", failsWith: "old" }],
      testsOnly: true,
    });
    expect(run.failure?.happened).toContain(
      "They already pass, because this step also changed a.txt in web.",
    );
  });

  it.each([
    [
      "Vitest",
      " FAIL  src/a.test.ts [ src/a.test.ts ]\nError: no module\n FAIL  src/b.test.ts > old",
      ["src/a.test.ts", "src/b.test.ts > old"],
    ],
    [
      "Vitest, outside of a test",
      " FAIL  b.test.ts > old\n⎯⎯ Unhandled Errors ⎯⎯",
      ["b.test.ts > old", "Unhandled Errors"],
    ],
    [
      "Jest",
      "FAIL src/a.test.js\n  ● Test suite failed to run\nFAIL src/b.test.js\n  ● old",
      ["src/a.test.js", "old"],
    ],
    [
      "Go",
      "--- FAIL: TestOld (0.00s)\nFAIL\nFAIL\tx/a\t0.1s\nFAIL\tx/b\t0.2s\nFAIL\tx/c [build failed]\nok  \tx/d\t0.1s",
      ["TestOld", "x/b", "x/c [build failed]"],
    ],
    ["pytest", "ERROR tests/a.py - no module", ["tests/a.py"]],
  ])("names a file that could not be run, in %s", (_, output, names) => {
    expect(failingTests(output)).toEqual(names);
  });

  runs(
    "counts a test that never ends",
    async () => {
      const w = await setup({ "a.txt": "x\n" }, undefined, {}, 4000);
      const commit = await w.commit({
        "test/a.test.js": `${breaks("old")}require("node:test")("hangs", () => new Promise(() => setInterval(() => {}, 1000)));\n`,
      });
      const run = await w.proof.judge(w.asked(commit));
      expect(run.outcome).toBe("failed");
      expect(run.failure?.happened).toContain("did not finish");
    },
    90_000,
  );
});

describe("what a run leaves to look at", () => {
  const png = "\\211PNG\\r\\n\\032\\n";
  const make = [
    `printf '${png}a' > a.png`,
    `printf '${png}b' > b-failed.png`,
    "echo text > text.png",
    "ln -s ../outside.png out.png",
    "printf '\\033[32mok\\033[0m\\ntoken=abcdefghijk123\\n'",
  ].join("\n");
  const sender = { jobId: "j", delivery: 1, token: "t" };

  async function shots(keep: (name: string) => Promise<unknown>) {
    const w = await setup({ "make.sh": make }, undefined, {}, undefined, {
      keepPicture: (_: string, __: string, ___: number, name: string) =>
        keep(name),
    });
    w.own.commands.test = "sh make.sh";
    const commit = await w.commit({ "a.txt": "x\n" });
    const asked = () => ({ ...w.asked(commit), sender });
    return { ...w, commit, asked };
  }
  const kept = async (name: string) => ({ id: name, name });

  runs(
    "is the end of the output and the pictures, which are not kept",
    async () => {
      const w = await shots(kept);
      const first = await w.proof.judge(w.asked());
      expect(first.log).toBe("ok\ntoken=[covered]");
      expect(first.pictures?.map((one) => one.name)).toEqual([
        "b-failed.png",
        "a.png",
      ]);
      const second = await w.proof.judge(w.asked());
      expect(second).toMatchObject({ outcome: "passed", log: first.log });
      expect(second.pictures).toBeUndefined();
      // Asked for by a person, it runs again.
      const again = await w.proof.again(
        sender,
        {
          repositoryId: "web",
          commit: w.commit,
          starts: [{ repositoryId: "web", commit: w.commit }],
        },
        join(w.at, "again"),
        new AbortController().signal,
      );
      expect(again.pictures).toHaveLength(2);
      // A result that was kept without the output still counts.
      const folder = join(w.data, "proof");
      for (const name of readdirSync(folder)) {
        const { end: _, ...old } = JSON.parse(
          readFileSync(join(folder, name), "utf8"),
        );
        await writeFile(join(folder, name), JSON.stringify(old));
      }
      const third = await w.proof.judge(w.asked());
      expect(third.outcome).toBe("passed");
      expect(third.log).toBeUndefined();
    },
    120_000,
  );

  runs(
    "never holds the work up when a picture cannot be sent",
    async () => {
      const w = await shots(() => new Promise(() => {}));
      const run = await w.proof.judge(w.asked());
      expect(run).toMatchObject({ outcome: "passed" });
      expect(run.pictures).toBeUndefined();
    },
    60_000,
  );
});
