// The same change in many places: what code finds, runs and compares.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { JobMaterial, SearchFor, Ticket } from "@asmodeus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { job, material, stageRun } from "../briefing/testing.ts";
import { spaceReady } from "../sandbox/ready.ts";
import { createGit } from "./git.ts";
import {
  comparePlaces,
  everyPlace,
  findPlaces,
  judging,
  nothingLeft,
  scriptRuns,
} from "./samechange.ts";
import type { Result } from "./state.ts";
import {
  buildServer,
  createWorld,
  slow,
  until,
  type World,
} from "./testing/world.ts";

const { ready } = await spaceReady();
const roots: string[] = [];
afterEach(async () => {
  for (const root of roots.splice(0))
    await rm(root, { recursive: true, force: true, maxRetries: 3 });
});

/** A repository with these files, and a folder where an agent works on it. */
async function here(files: Record<string, string>) {
  const root = await mkdtemp(join(tmpdir(), "places-"));
  roots.push(root);
  const place = join(root, "person");
  const write = async (at: string, more: Record<string, string>) => {
    for (const [file, text] of Object.entries(more)) {
      await mkdir(dirname(join(at, file)), { recursive: true });
      await writeFile(join(at, file), text);
    }
  };
  await write(place, files);
  const run = (...args: string[]) =>
    execFileSync(
      "git",
      ["-C", place, "-c", "user.name=T", "-c", "user.email=t@t", ...args],
      { encoding: "utf8" },
    ).trim();
  run("init", "-q", "-b", "main");
  run("add", "-A");
  run("commit", "-q", "-m", "Start");
  const commit = run("rev-parse", "HEAD");
  const data = join(root, "runner");
  await mkdir(data);
  const git = createGit({ data });
  const source = {
    id: "r1",
    place,
    mainBranch: "main",
    protectedFiles: [".env*"],
  };
  await git.main(source);
  const folder = join(root, "work", "web");
  await git.checkOut("r1", commit, folder, join(root, "index"));
  return {
    root,
    data,
    git,
    source,
    commit,
    folder,
    write: (more: Record<string, string>) => write(folder, more),
    now: () => git.snapshot("r1", commit, folder, join(root, "look")),
    /** What the app says to an agent that hands this in. */
    judge(more: Partial<JobMaterial>, stage: "plan" | "build" = "build") {
      const starts = [{ repositoryId: "r1", commit }];
      const has = material(more);
      return judging({
        git,
        material: {
          ...has,
          repositories: has.repositories.map((r) =>
            r.id === "r1" ? { ...r, ...source } : r,
          ),
        },
        given: {
          job: job({ startCommits: starts }),
          stageRun: { ...stageRun, stage },
          token: "t",
        },
        around: {
          data,
          dir: join(root, "work"),
          folder,
          toolchains: [dirname(dirname(process.execPath))],
        },
        limit: 20_000,
      });
    },
  };
}

const done = (more: Partial<Extract<Result, { kind: "done" }>>): Result => ({
  kind: "done",
  documents: [],
  checks: [],
  handover: { done: [], open: [], needs: [] },
  ...more,
});
const finding = (search: SearchFor) => search;

describe("the places of a change", () => {
  it("are found by patterns and words, and never in a closed file", async () => {
    const { git, source, commit } = await here({
      "a.md": "Hallo Sie\n",
      "texts/ä b.md": "Für Sie\n",
      "texts/deep/c.md": "Siegel\n",
      "texts/d.txt": "Sie\n",
      "texts/AGENTS.md": "Sie\n",
      ".env.local": "Sie\n",
      "bin.dat": "Sie\0x",
    });
    const found = (search: SearchFor) =>
      findPlaces(git, source, commit, search);
    expect(
      (await found({ paths: ["texts/**/*.md"], contains: "\\bSie\\b" })).files,
    ).toEqual(["texts/ä b.md"]);
    expect(await found({ paths: ["**"], contains: "Sie" })).toEqual({
      files: ["a.md", "texts/d.txt", "texts/deep/c.md", "texts/ä b.md"],
      closed: [".env.local", "texts/AGENTS.md"],
    });
    // A letter with dots belongs to its word.
    expect(
      (await found({ paths: ["**"], contains: "\\bFür\\b.\\bSie\\b" })).files,
    ).toEqual(["texts/ä b.md"]);
    expect((await found({ paths: ["**"], contains: "\\br\\b" })).files).toEqual(
      [],
    );
    expect((await found({ paths: ["./texts"] })).files).toEqual([
      "texts/d.txt",
      "texts/deep/c.md",
      "texts/ä b.md",
    ]);
    expect((await found({ paths: ["none/**"] })).files).toEqual([]);
    await expect(found({ paths: ["**"], contains: "(" })).rejects.toThrow();
  });

  it("are each changed, or named with a reason", async () => {
    const { git, source, commit, write, now } = await here({
      "a.md": "Sie\n",
      "b.md": "Sie\nSie\n",
      "c.md": "Sie\n",
      "words.json": "Sie\n",
    });
    const list = {
      search: finding({ paths: ["*"], contains: "Sie", gone: true }),
      files: ["a.md", "b.md"],
      shared: ["words.json"],
      leftOut: [{ file: "a.md", reason: "An old reason." }],
    };
    await write({ "a.md": "Du\n", "b.md": "Du\nSie\n" });
    const look = async (
      more = {},
      left: { file: string; reason: string }[] = [],
    ) =>
      comparePlaces(
        git,
        source,
        { ...list, ...more },
        { base: commit, now: await now() },
        left,
      );
    const first = await look();
    // c.md came in after the list was made. The shared file has a job of its own.
    expect(first.checks.map((c) => [c.check, c.failure?.happened])).toEqual([
      [everyPlace, "Not changed, and no reason: c.md."],
      [nothingLeft, "It is still in: b.md, words.json."],
    ]);
    // What was changed needs no reason any more.
    expect(first.leftOut).toEqual([]);

    // A group is measured by its own files only.
    const group = await look({ only: ["a.md"], files: ["a.md"] });
    expect(group).toEqual({ checks: [], leftOut: [] });

    await write({ "b.md": "Du\nDu\n", "words.json": "Du\n" });
    const left = [{ file: "./c.md", reason: "It is a letter." }];
    expect(await look({}, left)).toEqual({
      checks: [],
      leftOut: [{ file: "c.md", reason: "It is a letter." }],
    });
  });

  it("are looked up when a plan is handed in, and the agent hears what is wrong", async () => {
    const { judge } = await here({ "a.md": "Sie\n", "AGENTS.md": "Sie\n" });
    const look = judge({}, "plan");
    const plan = (repositoryId: string, contains: string) =>
      done({
        batch: [
          {
            repositoryId,
            part: "WEB",
            search: { paths: ["**"], contains },
            shared: [],
          },
        ],
      });
    const good = await look(plan("r1", "Sie"), false);
    expect(good).toMatchObject({
      result: {
        places: [{ repositoryId: "r1", files: ["a.md"] }],
        handover: {
          open: ["Only a person may change these places in web: AGENTS.md."],
        },
      },
    });
    for (const [id, words, says] of [
      ["r1", "Nobody", "finds no file"],
      ["r1", "(", "cannot be read"],
      ["r9", "Sie", "is not the id"],
    ] as const) {
      const wrong = await look(plan(id, words), false);
      expect("problem" in wrong && wrong.problem).toContain(says);
      // The second time the app itself sends the plan back.
      expect(await look(plan(id, words), true)).toHaveProperty("result");
    }
  });
});

describe.runIf(ready)("the script of an exact change", () => {
  const exact = {
    ticket: { ...material().ticket, path: "exact" } as Ticket,
  };
  const search = { paths: ["src/**"], contains: "Customer", gone: true };
  const rename = `
import { readFileSync, writeFileSync } from "node:fs";
for (const file of readFileSync(0, "utf8").split("\\n").filter(Boolean)) {
  if (file.endsWith("law.md")) continue;
  writeFileSync(file, readFileSync(file, "utf8").replaceAll("Customer", "Client"));
}`;
  const files = Object.fromEntries(
    Array.from({ length: 210 }, (_, i) => [`src/${i}.ts`, "new Customer()\n"]),
  );

  it("runs over every place, and nothing else is touched", async () => {
    const { judge, folder, git, commit, now } = await here({
      ...files,
      "src/law.md": "The Customer Act\n",
      "README.md": "Customer\n",
    });
    const look = judge(exact);
    const without = await look(
      done({ script: { text: rename, search } }),
      false,
    );
    // A place that stays is named.
    expect("problem" in without && without.problem).toContain("src/law.md");
    const all = await look(
      done({
        script: { text: rename, search },
        leftOut: [{ file: "src/law.md", reason: "The name of a law." }],
      }),
      false,
    );
    expect(all).toHaveProperty("result");
    expect(readFileSync(join(folder, "src/209.ts"), "utf8")).toBe(
      "new Client()\n",
    );
    const changed = await git.changes("r1", commit, await now());
    expect(changed).toHaveLength(210);
    expect(changed.every((one) => one.path.startsWith("src/"))).toBe(true);
  });

  it("is refused when it fails, touches more, is not stable or has a way out", async () => {
    const { judge } = await here({ "src/a.ts": "Customer\n", "b.ts": "b\n" });
    const look = judge(exact);
    const said = async (text: string) => {
      const found = await look(done({ script: { text, search } }), false);
      return "problem" in found ? found.problem : "";
    };
    const fs = `import * as fs from "node:fs";`;
    expect(await said(`throw new Error("no such word")`)).toContain(
      "no such word",
    );
    expect(await said(`${fs} fs.writeFileSync("b.ts", "x");`)).toContain(
      "not given: b.ts",
    );
    expect(
      await said(`${fs} fs.appendFileSync("src/a.ts", "more\\n");`),
    ).toContain("changes something again: src/a.ts");
    expect(await said(`await fetch("https://example.com");`)).toContain(
      "ended with code",
    );
    expect(
      await said(`${fs} fs.writeFileSync("../../outside.txt", "x");`),
    ).toContain("ended with code");
    // The second time it is a check that failed, and the work is not lost.
    const last = await look(
      done({ script: { text: "process.exit(3)", search } }),
      true,
    );
    expect(last).toMatchObject({
      result: { checks: [{ check: scriptRuns, outcome: "failed" }] },
    });
  });
});

describe("a change in 200 files", () => {
  let programs: string;
  let world: World | undefined;
  beforeAll(async () => {
    programs = await buildServer();
  }, 120_000 * slow);
  afterEach(async () => {
    await world?.close();
    world = undefined;
  });
  afterAll(() => rm(programs, { recursive: true, force: true }));

  const accept = (w: World) =>
    w.cards().some((card) => card.kind === "accept") && w.outbox() === 0;
  /** How many files each start of a builder was given, the trial first. */
  const sizes = (w: World) =>
    w
      .record()
      .filter((line) => line.startsWith("does "))
      .map((line) => Number(line.slice(5)));
  const text = (w: World, file: string) =>
    w.git(
      `runner/repositories/${w.repository}.git`,
      "show",
      `refs/heads/work/${w.ticket.id}:${file}`,
    );

  /** Every place is changed or has a reason, and nothing else was touched. */
  function expectAll(w: World) {
    const repository = `runner/repositories/${w.repository}.git`;
    const changed = w
      .git(
        repository,
        "diff",
        "--name-only",
        w.git("person", "rev-parse", "main"),
        `refs/heads/work/${w.ticket.id}`,
      )
      .split("\n");
    const quoted = [7, 77, 177].map((n) => `texts/${n}.md`);
    expect(changed.sort()).toEqual(
      [
        "words.txt",
        ...Array.from({ length: 200 }, (_, i) => `texts/${i}.md`).filter(
          (file) => !quoted.includes(file),
        ),
      ].sort(),
    );
    expect(text(w, "texts/199.md")).toBe("Text 199\nHallo Du");
    expect(text(w, "texts/77.md")).toBe("Text 77\nHallo Sie");
    expect(text(w, "other.md")).toBe("Hallo Sie");
    expect(w.commits(`work/${w.ticket.id}`).length).toBeGreaterThan(8);
  }

  it(
    "ends with every place changed or named, and nothing else touched",
    async () => {
      const w = await createWorld(programs, { places: 200 });
      world = w;
      const runner = w.startRunner({ agent: "places", most: 4 });
      await until(() => accept(w), 120_000);
      expectAll(w);
      const all = sizes(w);
      expect(all[0]).toBe(5);
      expect(all.at(-1)).toBe(1);
      expect(all.reduce((sum, one) => sum + one, 0)).toBe(201);
      expect(all).toHaveLength(1 + 8 + 1);
      await runner.close();
    },
    180_000 * slow,
  );

  it(
    "loses one group when the app breaks off, and does only open groups after a stop",
    async () => {
      const w = await createWorld(programs, { places: 200 });
      world = w;
      const first = w.startRunner({
        agent: "places",
        most: 2,
        killAt: "agent ready 5",
      });
      await first.ended;
      const second = w.startRunner({ agent: "places", most: 1 });
      const groups = () =>
        w.jobs().filter((j) => j.taskId && j.end === "handed_in").length;
      await until(() => groups() >= 5, 60_000);
      await w.command("cancel");
      await until(() => w.jobs().every((j) => j.end) && w.outbox() === 0);
      const before = groups();
      expect(before).toBeLessThan(9);
      await w.command("start");
      await until(() => accept(w), 120_000);
      expectAll(w);
      // Nothing that was in was done again.
      expect(groups()).toBe(10);
      await second.close();
    },
    180_000 * slow,
  );
});
