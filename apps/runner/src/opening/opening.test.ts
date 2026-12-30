import { execFileSync } from "node:child_process";
import { readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import type { OpeningReport, OpeningWork } from "@asmodeus/contracts";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { foldersOf, nodeFolder } from "../computer.ts";
import { repository, run, temporary, write } from "../connect/testing.ts";
import { Refused } from "../jobs/server.ts";
import { spaceReady } from "../sandbox/ready.ts";
import { createOpener, type Opening } from "./index.ts";

const ready = await spaceReady();

const serving = (text: string) =>
  `require("node:http").createServer((q, s) => s.end(${JSON.stringify(text)} + " " + (process.env.PAY_KEY ?? ""))).listen(process.env.PORT);`;

describe.skipIf(!ready.ready)("opening a result", () => {
  let root: string;
  let data: string;
  let place: string;
  let commit: string;
  let takes: OpeningWork[];
  let reports: (OpeningReport & { id: string })[];
  let refuse: string | undefined;
  let opener: Awaited<ReturnType<typeof createOpener>> | undefined;
  let marker: string;

  beforeEach(async () => {
    root = await temporary();
    data = join(root, "data");
    place = join(root, "web");
    takes = [];
    reports = [];
    refuse = undefined;
    opener = undefined;
    marker = `opening-${process.pid}-${Date.now()}`;
    await repository(place, { "server.js": serving("main") });
    run(place, "checkout", "-q", "-b", "ticket");
    await write(place, { "server.js": serving("ticket") });
    run(place, "commit", "-qam", "two");
    commit = run(place, "rev-parse", "HEAD");
    run(place, "checkout", "-q", "main");
  });
  afterEach(async () => {
    await opener?.close();
    await rm(root, { recursive: true, force: true });
  });

  const running = () => {
    try {
      return execFileSync("pgrep", ["-f", marker], { encoding: "utf8" })
        .trim()
        .split("\n").length;
    } catch {
      return 0;
    }
  };
  const work = (
    id: string,
    part: Record<string, unknown> = {},
    at = commit,
  ): OpeningWork =>
    ({
      id,
      do: "open",
      repositories: [
        { id: "web", name: "Web shop", place, mainBranch: "main" },
      ],
      commits: [{ repositoryId: "web", commit: at }],
      recipe: {
        parts: [
          {
            repositoryId: "web",
            kind: "opens",
            settings: ["PAY_KEY"],
            start: `node server.js ${marker}`,
            ...part,
          },
        ],
      },
    }) as OpeningWork;
  const close = (id: string) =>
    ({ id, do: "close", repositories: [], commits: [] }) as OpeningWork;

  const begin = async (more: Partial<Opening> = {}) => {
    opener = await createOpener({
      data,
      env: { PATH: process.env.PATH ?? "", PAY_KEY: "very-private-value" },
      server: {
        takeOpening: async () => takes.shift(),
        async reportOpening(id, one) {
          if (refuse === id) throw new Refused("not_found", "Nobody waits.");
          reports.push({ ...one, id });
        },
      },
      toolchains: foldersOf({
        node: { version: "1", folder: await nodeFolder() },
      }),
      limits: { ready: 10_000 },
      idle: 20,
      beat: 50,
      still: 100,
      look: 50,
      ...more,
    });
  };
  const until = (id: string, reached: OpeningReport["reached"]) =>
    vi.waitFor(
      () => {
        const found = reports.find(
          (one) => one.id === id && one.reached === reached,
        );
        expect(found, JSON.stringify(reports)).toBeDefined();
        return found as OpeningReport;
      },
      { timeout: 30_000, interval: 20 },
    );
  const left = async () => [
    ...(await readdir(join(data, "opening/checkouts")).catch(() => [])),
    ...(await readdir(join(data, "opening/apps")).catch(() => [])),
  ];
  const gone = () =>
    vi.waitFor(
      async () => {
        expect(await left()).toEqual([]);
        expect(running()).toBe(0);
      },
      { timeout: 20_000 },
    );
  const page = async (one: OpeningReport) =>
    (await fetch(one.address as string)).text();

  test("opens the code of the ticket, one at a time, until it is closed", async () => {
    await begin();
    takes.push(work("a"));
    const first = await until("a", "open");
    expect(first.address).toMatch(/^http:\/\/localhost:\d+$/);
    expect(first.missing).toEqual(["PAY_KEY"]);
    expect((await page(first)).trim()).toBe("ticket");
    expect(reports[0]).toMatchObject({ reached: "starting" });
    expect(reports.some((one) => one.doing === "Starting Web shop")).toBe(true);
    // It says again and again that it is open.
    await vi.waitFor(() =>
      expect(
        reports.filter((one) => one.reached === "open").length,
      ).toBeGreaterThan(2),
    );

    // The closed space of Linux adds processes of its own.
    const one = running();
    expect(one).toBeGreaterThan(0);
    takes.push(work("b"));
    const second = await until("b", "open");
    await until("a", "closed");
    // The one before is gone. Its port may be taken again.
    expect(running()).toBe(one);
    expect(await readdir(join(data, "opening/checkouts"))).toHaveLength(1);

    // An old one is closed already.
    takes.push(close("a"), close("b"));
    await until("b", "closed");
    await gone();
    await expect(page(second)).rejects.toThrow();
    expect(JSON.stringify(reports)).not.toContain("very-private-value");
    expect(JSON.stringify(reports)).not.toContain(data);
  }, 90_000);

  test("is closed after its time, and when the runner ends", async () => {
    await begin({ keep: 300 });
    takes.push(work("a"));
    await until("a", "closed");
    await gone();
    await opener?.close();
    reports = [];
    await begin();
    takes.push(work("b"));
    await until("b", "open");
    await opener?.close();
    expect(reports.at(-1)).toMatchObject({ reached: "closed" });
    await gone();
  }, 90_000);

  test("shows what a command printed, and says when it fails", async () => {
    await begin();
    takes.push(work("a", { kind: "command", start: "seq 30" }));
    const ran = await until("a", "ran");
    expect(ran.lines).toHaveLength(20);
    expect(ran.lines?.at(-1)).toBe("30");
    takes.push(work("b", { kind: "command", start: "echo oh; exit 4" }));
    expect(await until("b", "failed")).toMatchObject({
      reason: "It ended with code 4.",
      lines: ["oh"],
    });
    takes.push(work("c", { kind: "tests_only", start: undefined }));
    expect(await until("c", "tests_only")).toMatchObject({
      reason: "There is nothing to open.",
    });
    await gone();
    expect(reports.some((one) => one.reached === "closed")).toBe(false);
  }, 90_000);

  test("says why it did not start, or ended by itself", async () => {
    await begin();
    takes.push(work("a", { start: `echo no room; pwd; exit 3` }));
    const failed = await until("a", "failed");
    expect(failed.reason).toBe("It did not start: It ended with code 3.");
    expect(failed.lines).toContain("no room");
    expect(JSON.stringify(failed)).not.toContain(data);

    takes.push(
      work("b", {
        start: `node -e 'const s=require("node:http").createServer().listen(process.env.PORT); setTimeout(()=>{console.log("bye"); process.exit(0)}, 1500)'`,
      }),
    );
    await until("b", "open");
    expect(await until("b", "failed")).toMatchObject({
      reason: "It ended by itself.",
      lines: expect.arrayContaining(["Web shop: bye"]),
    });
    await gone();

    takes.push(work("c", {}, "0".repeat(40)));
    expect(await until("c", "failed")).toMatchObject({
      reason: "The code of this ticket is not on this computer.",
    });
    await gone();
  }, 90_000);

  test("starts what the ticket needs, and answers for what cannot run", async () => {
    const others = ["billing", "unused"].map((name) => join(root, name));
    for (const at of others)
      await repository(at, {
        "openapi.yaml":
          "paths:\n  /total:\n    get:\n      responses:\n        200:\n          content:\n            application/json:\n              example: { total: 42 }\n",
      });
    await write(place, {
      "server.js": `require("node:http").createServer(async (q, s) => s.end(await (await fetch(process.env.BILLING + "/total")).text())).listen(process.env.PORT);`,
    });
    run(place, "commit", "-qam", "calls billing");
    const calls = run(place, "rev-parse", "HEAD");
    const one = work("a", {
      needs: [{ repositoryId: "billing", setting: "BILLING" }],
      settings: [],
    });
    const stopped = (id: string) => ({
      repositoryId: id,
      kind: "opens" as const,
      settings: [],
      start: "a-language-that-is-not-here serve",
    });
    one.recipe?.parts.unshift(stopped("unused"), stopped("billing"));
    one.commits = [{ repositoryId: "web", commit: calls }];
    for (const at of others) {
      const id = at.endsWith("billing") ? "billing" : "unused";
      one.repositories.push({
        ...(one.repositories[0] as (typeof one.repositories)[0]),
        id,
        name: id,
        place: at,
      });
      one.commits.push({
        repositoryId: id,
        commit: run(at, "rev-parse", "HEAD"),
      });
    }
    one.changed = ["web"];
    one.agreements = [
      {
        fromRepositoryId: "web",
        toRepositoryId: "billing",
        kind: "openapi",
        file: "openapi.yaml",
      },
    ] as unknown as NonNullable<OpeningWork["agreements"]>;
    await begin();
    takes.push(one);
    const opened = await until("a", "open");
    expect(opened.standIns).toEqual(["billing"]);
    expect(JSON.parse(await page(opened))).toEqual({ total: 42 });
    expect(reports.some((r) => r.doing?.includes("unused"))).toBe(false);

    // What was changed has to run for real.
    takes.push({ ...one, id: "b", changed: ["web", "billing"] });
    expect(await until("b", "failed")).not.toHaveProperty("standIns");
    await gone();
  }, 90_000);

  test("ends when nobody waits, also in the middle of installing", async () => {
    await begin();
    takes.push(
      work("a", { install: `node -e 'setTimeout(()=>{}, 60000)' ${marker}` }),
    );
    await vi.waitFor(() => expect(running()).toBeGreaterThan(0), {
      timeout: 30_000,
    });
    refuse = "a";
    await gone();
    expect(reports.some((one) => one.reached === "failed")).toBe(false);

    takes.push(
      work("b", { install: `node -e 'setTimeout(()=>{}, 60000)' ${marker}` }),
    );
    await vi.waitFor(() => expect(running()).toBeGreaterThan(0), {
      timeout: 30_000,
    });
    takes.push(close("b"));
    await until("b", "closed");
    await gone();
    expect(reports.some((one) => one.reached === "failed")).toBe(false);
  }, 90_000);
});
