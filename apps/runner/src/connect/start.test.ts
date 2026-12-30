import { readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import type { StartReport } from "@asmodeus/contracts";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { foldersOf, nodeFolder } from "../computer.ts";
import { failingTests } from "../jobs/proof.ts";
import { spaceReady } from "../sandbox/ready.ts";
import { lookAt } from "./read.ts";
import { endStarts, passedCount, startCode } from "./start.ts";
import { computer, repository, temporary } from "./testing.ts";

const ready = await spaceReady();

test.each([
  [" Test Files  1 failed (1)\n      Tests  1 failed | 4 passed (5)\n", 4],
  ["Tests:       2 failed, 7 passed, 9 total\n", 7],
  ["ℹ tests 3\nℹ pass 3\n", 3],
  ["  12 passing (1s)\n  1 failing\n", 12],
  ["=== 1 failed, 297 passed in 2.1s ===\n", 297],
  [
    "test result: ok. 3 passed; 0 failed\ntest result: ok. 2 passed; 0 failed\n",
    5,
  ],
  ["10 examples, 1 failure\n", 9],
  ["all good\n", undefined],
])("counts %j", (output, passed) => {
  expect(passedCount(output)).toBe(passed);
});

test.each([
  [
    "  2 passing\n  1 failing\n\n  1) web-service\n       GET /api\n         answers 404:\n     Error: no\n",
    "web-service GET /api answers 404",
  ],
  ["rspec ./spec/a_spec.rb:3 # Pool gives one back", "Pool gives one back"],
  ["AppTest > opens() FAILED", "AppTest > opens()"],
  ["TestPool#test_size [test/pool.rb:4]:", "TestPool#test_size"],
  ["1) Tests\\AppTest::testOpens", "Tests\\AppTest::testOpens"],
])("names the failing test in %j", (output, name) => {
  expect(failingTests(output)).toEqual([name]);
});

describe.skipIf(!ready.ready)("starting", () => {
  let root: string;
  beforeEach(async () => {
    root = await temporary();
  });
  afterEach(() => rm(root, { recursive: true, force: true }));

  const tests = (more: string) => ({
    "package.json": JSON.stringify({
      scripts: { dev: "node server.js", test: "node --test" },
      dependencies: { express: "5" },
    }),
    "server.js":
      'require("node:http").createServer((q, s) => s.end("ok")).listen(process.env.PORT);',
    "a.test.js": `const { test } = require("node:test");\nconst fs = require("node:fs");\n${more}`,
  });

  const start = async (
    more: string,
    options: { keep?: number; signal?: AbortSignal } = {},
    change: (run: Record<string, unknown>) => void = () => {},
  ) => {
    const data = join(root, "data");
    await repository(join(root, "shop/web"), tests(more));
    const found = await lookAt(join(root, "shop"), {
      data,
      computer,
      home: join(root, "home"),
    });
    for (const one of found) {
      // Nothing to install, so that no registry is needed.
      delete one.run.install;
      change(one.run);
    }
    const reports: StartReport[] = [];
    const env = { PATH: process.env.PATH ?? "" };
    await startCode(found, {
      data,
      env,
      toolchains: foldersOf({
        node: { version: "1", folder: await nodeFolder() },
      }),
      signal: options.signal ?? new AbortController().signal,
      keep: options.keep ?? 0,
      beat: 100,
      limits: { ready: 10_000 },
      report: async (one) => void reports.push(one),
    });
    return { reports, data, env };
  };
  const leftIn = async (data: string) => [
    ...(await readdir(join(data, "apps")).catch(() => [])),
    ...(await readdir(join(data, "checkouts")).catch(() => [])),
  ];

  test("starts the app, and leaves out what fails only sometimes", async () => {
    const { reports, data } = await start(
      `test("good", () => {});
       test("sometimes", () => { if (!fs.existsSync("seen")) { fs.writeFileSync("seen", ""); throw new Error("first"); } });
       test("always", () => { throw new Error("broken"); });`,
      { keep: 100 },
    );
    const done = reports.find((one) => one.done) as StartReport;
    expect(done.address).toMatch(/^http:\/\/localhost:\d+$/);
    expect(done.parts).toMatchObject([
      {
        key: "web",
        went: "started",
        tests: { outcome: "failed", passed: 2, failed: ["always"] },
      },
    ]);
    expect(
      reports.some((one) => one.doing === "Running the tests of web"),
    ).toBe(true);
    // The time to look at it is over.
    expect(reports.at(-1)?.address).toBeUndefined();
    expect(await leftIn(data)).toEqual([]);
  }, 60_000);

  test("passes, and says when it does not start", async () => {
    const { reports } = await start('test("good", () => {});', {}, (run) => {
      run.start = "exit 3";
    });
    expect(reports.at(-1)).toMatchObject({
      done: true,
      parts: [
        {
          went: "failed",
          problem: "It did not start: It ended with code 3.",
          tests: { outcome: "passed", passed: 1, failed: [] },
        },
      ],
    });
  }, 60_000);

  test("a cancel in the middle leaves nothing running and no folder", async () => {
    const stop = new AbortController();
    setTimeout(() => stop.abort(), 1500);
    const began = Date.now();
    await expect(
      start(
        'test("long", async () => { await new Promise((done) => setTimeout(done, 60_000)); });',
        { signal: stop.signal },
      ),
    ).rejects.toThrow();
    expect(Date.now() - began).toBeLessThan(20_000);
    const data = join(root, "data");
    expect(await leftIn(data)).toEqual([]);
    await endStarts({ data, env: {} });
  }, 60_000);
});
