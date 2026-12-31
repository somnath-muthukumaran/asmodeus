// Merges with made-up repositories and a server that only says what to merge.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { chmod, mkdir, mkdtemp, rm, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type {
  JobDelivery,
  JobMaterial,
  Journey,
  Repository as Known,
  RunRecipe,
} from "@asmodeus/contracts";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { spaceReady } from "../sandbox/ready.ts";
import { createGit, itemBranch, NeedsPerson } from "./git.ts";
import { createMerge } from "./merge.ts";
import type { ServerClient } from "./server.ts";

// Commands only run in a closed space, which is not possible everywhere.
const ready = await spaceReady();
const runs = it.skipIf(!ready.ready);

// Each test makes real repositories and several merges.
vi.setConfig({ testTimeout: 30_000 });

let root: string;
let count = 0;
beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "jobs-main-"));
});
afterAll(() => rm(root, { recursive: true, force: true }));

const sh = (cwd: string, ...args: string[]) =>
  execFileSync(
    "git",
    ["-c", "user.name=T", "-c", "user.email=t@t.test", ...args],
    { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] },
  ).trimEnd();

let base: string;
let git: ReturnType<typeof createGit>;
let repos: Map<string, Repo>;
let material: Partial<JobMaterial>;
let merging: ReturnType<typeof createMerge>;
let n = 0;

type Repo = ReturnType<typeof handle>;

async function write(folder: string, files: Record<string, string | null>) {
  for (const [path, text] of Object.entries(files)) {
    if (text === null) await unlink(join(folder, path));
    else {
      await mkdir(dirname(join(folder, path)), { recursive: true });
      await writeFile(join(folder, path), text);
    }
  }
}

async function repo(
  id: string,
  files: Record<string, string> = { "a.txt": "one\n" },
  commands: Known["commands"] = {},
) {
  const place = join(base, id);
  await mkdir(place, { recursive: true });
  await write(place, files);
  sh(place, "init", "-q", "-b", "main");
  sh(place, "add", "-A");
  sh(place, "commit", "-q", "-m", "Start");
  const made = handle(id, place, commands);
  repos.set(id, made);
  return made;
}

function handle(id: string, place: string, commands: Known["commands"]) {
  const source = { id, place, mainBranch: "main", protectedFiles: [] };
  return {
    id,
    place,
    source,
    known: { id, name: id, commands } as Known,
    git: (...args: string[]) => sh(place, ...args),
    head: (name = "main") => sh(place, "rev-parse", name),
    read: (path: string) => readFileSync(join(place, path), "utf8"),
    status: () => sh(place, "status", "--porcelain"),
    async commit(changes: Record<string, string | null>) {
      await write(place, changes);
      sh(place, "add", "-A");
      sh(place, "commit", "-q", "-m", "More");
    },
  };
}

/** The accepted work of a ticket, on the branch of the runner. */
async function work(
  one: Repo,
  changes: Record<string, string | null>,
  item = "t1",
) {
  const start = await git.start(one.source, []);
  const folder = join(base, `work-${++n}`);
  const index = join(base, `index-${n}`);
  await git.checkOut(one.id, start, folder, index);
  await write(folder, changes);
  const { commit } = await git.save({
    source: one.source,
    jobId: `w${n}`,
    delivery: 1,
    parent: start,
    folder,
    index,
  });
  await git.accept(one.id, item, commit);
  return commit;
}

interface Asked {
  takeBack?: boolean;
  job?: string;
  recipe?: RunRecipe;
  journeys?: Journey[];
  at?: (step: string) => void | Promise<void>;
}

async function merge(one: Repo, commit: string, asked: Asked = {}) {
  const job = asked.job ?? `j${++n}`;
  material = {
    merge: { commit, takeBack: !!asked.takeBack },
    ticket: {
      title: "A fix",
      number: 7,
      repositories: [{ repositoryId: one.id, branch: "", merged: false }],
    } as never,
    repositories: [...repos.values()].map((r) => r.known),
    agreements: [],
    ...(asked.recipe ? { recipe: asked.recipe } : {}),
    ...(asked.journeys ? { journeys: asked.journeys } : {}),
  };
  const later: Promise<void>[] = [];
  const result = await merging.merge(
    {
      job: {
        id: job,
        delivery: 1,
        repositoryId: one.id,
        startCommits: [...repos.values()].map((r) => ({
          repositoryId: r.id,
          commit: r.head(),
        })),
      },
      token: "token",
      stageRun: { stage: "release", itemId: "t1" },
    } as JobDelivery,
    join(base, `data/work/${job}`),
    {
      signal: new AbortController().signal,
      seal() {},
      at(step) {
        const done = asked.at?.(step);
        if (done) later.push(done);
      },
    },
  );
  await Promise.all(later);
  if (result.kind !== "done") throw new Error(result.kind);
  return result;
}

/** A merge that is cut off right after main has moved. */
const cutOff = (one: Repo, commit: string) =>
  expect(
    merge(one, commit, {
      job: "cut",
      at(step) {
        if (step === "main moved") throw new Error("cut off");
      },
    }),
  ).rejects.toThrow("cut off");

beforeEach(async () => {
  base = join(root, String(++count));
  await mkdir(base);
  repos = new Map();
  const data = join(base, "data");
  git = createGit({ data });
  merging = createMerge({
    data,
    env: process.env,
    git,
    server: { material: async () => material } as unknown as ServerClient,
    repository: async (id) => ({
      ...(repos.get(id) as Repo).source,
      name: id,
    }),
  });
});

const nothing = "Nothing was tested: no commands are set.";

describe("main", () => {
  it("gets one commit with one parent, and says when nothing was tested", async () => {
    const web = await repo("web");
    const commit = await work(web, { "b.txt": "two\n", "a.txt": null });
    const before = web.head();
    const result = await merge(web, commit, { job: "one" });
    expect(result.commit).toBe(web.head());
    expect(result.handover.open).toEqual([nothing]);
    expect(web.git("log", "-1", "--format=%P")).toBe(before);
    expect(web.git("log", "-1", "--format=%B").trim()).toBe(
      "A fix\n\nTicket: 7\nJob: one",
    );
    expect(web.status()).toBe("");
    expect(existsSync(join(web.place, "a.txt"))).toBe(false);
    // Again, as after a kill: the same, and nothing more.
    expect((await merge(web, commit, { job: "one" })).commit).toBe(web.head());
    expect(web.git("for-each-ref", "refs/asmodeus")).toBe("");
  });

  it("does not move on a conflict, which names the files", async () => {
    const web = await repo("web");
    const commit = await work(web, { "a.txt": "ticket\n" });
    await web.commit({ "a.txt": "person\n" });
    const before = web.head();
    const result = await merge(web, commit);
    expect(result.commit).toBeUndefined();
    expect(result.checks).toMatchObject([
      {
        check: "Merge with main",
        outcome: "failed",
        failure: { happened: "Both changed the same place: a.txt." },
      },
    ]);
    expect(web.head()).toBe(before);
  });

  runs(
    "is tested again when it is changed outside, and keeps that commit",
    async () => {
      const web = await repo("web", { "a.txt": "one\n" }, { test: "ls" });
      const commit = await work(web, { "b.txt": "two\n" });
      const seen: string[] = [];
      await merge(web, commit, {
        at(step) {
          if (step !== "tested") return;
          seen.push(web.head());
          if (seen.length > 1) return;
          execFileSync("sh", [
            "-c",
            `cd '${web.place}' && echo x > c.txt && git add c.txt && git -c user.name=T -c user.email=t@t.test commit -q -m Outside`,
          ]);
        },
      });
      expect(seen).toHaveLength(2);
      expect(web.git("rev-parse", "main^")).toBe(seen[1]);
      expect(web.git("log", "--format=%s")).toBe("A fix\nOutside\nStart");
      expect(web.status()).toBe("");
    },
  );

  it("gives up when it is changed again and again", async () => {
    const web = await repo("web");
    const commit = await work(web, { "b.txt": "two\n" });
    let outside = 0;
    await expect(
      merge(web, commit, {
        at(step) {
          if (step === "tested")
            web.git("commit", "-q", "--allow-empty", "-m", `${++outside}`);
        },
      }),
    ).rejects.toThrow("again and again");
    expect(outside).toBe(5);
  });

  runs("stays when a command fails, and all commands run", async () => {
    const web = await repo(
      "web",
      { "a.txt": "one\n" },
      { install: "echo > installed", build: "test -f installed", test: "no" },
    );
    const before = web.head();
    const result = await merge(web, await work(web, { "b.txt": "two\n" }));
    expect(result.commit).toBeUndefined();
    expect(result.checks[0]?.failure?.happened).toBe(
      "“no” ended with code 127. The main branch already failed as well, and the output names no tests.",
    );
    expect(web.head()).toBe(before);
  });

  runs(
    "stays when a migration fails, and moves when all of the recipe works",
    async () => {
      const web = await repo("web");
      const commit = await work(web, { "b.txt": "two\n" });
      const before = web.head();
      const recipe = (migrate: string): RunRecipe => ({
        parts: [
          {
            repositoryId: "web",
            kind: "tests_only",
            settings: [],
            database: { kind: "sqlite", setting: "DB", migrate },
            tests: "test -f b.txt",
          },
        ],
      });
      const result = await merge(web, commit, {
        recipe: recipe("echo no such table; exit 1"),
      });
      expect(result.checks[0]?.failure?.happened).toContain("web, at migrate");
      expect(result.checks[0]?.failure?.log).toContain("no such table");
      expect(web.head()).toBe(before);
      const good = await merge(web, commit, {
        recipe: recipe('test -f "$DB"'),
      });
      expect(good.commit).toBe(web.head());
      expect(good.handover.open).toEqual([]);
    },
  );
});

describe("a journey over two tickets", () => {
  const way = (holds: boolean): Journey[] => [
    {
      mark: "Journey IDEA-7 J1",
      text: "Pay: put two things in, see the total. (points 1, 2)",
      writes: false,
      holds,
    },
  ];
  const says = (name: string, args: string, wanted: string) =>
    `require("node:test")("${name}", () => {
  const out = require("node:child_process").execFileSync(process.execPath, ["app.js", ${args}], { encoding: "utf8" });
  require("node:assert").equal(out.trim(), "${wanted}");
});
`;
  /** The one gives everything a new price, the other adds up what was put in. */
  const shop = async () => {
    const web = await repo(
      "web",
      {
        "app.js":
          'const price = require("./price.js");\nconsole.log(price(Number(process.argv[2])));\n',
        "price.js": "module.exports = (n) => n;\n",
      },
      { test: "node --test" },
    );
    const prices = await work(web, {
      "price.js": "module.exports = (n) => (n * 0.9).toFixed(0);\n",
      "price.test.js": says("a new price", '"100"', "90"),
      "way.test.js": says("Journey IDEA-7 J1: pay", '"100", "100"', "180"),
    });
    const total = (sum: string, item: string) =>
      work(
        web,
        {
          "app.js": `const price = require("./price.js");\nconsole.log(process.argv.slice(2).map((n) => price(Number(n))).reduce((a, b) => ${sum}));\n`,
          "total.test.js": says("the total", '"0", "5"', "5"),
        },
        item,
      );
    return { web, prices, total };
  };

  runs(
    "stops the last one when both pass alone and break it together",
    async () => {
      const { web, prices, total } = await shop();
      const broken = await total("a + b", "t2");
      // The way cannot be gone yet, and that holds nobody up.
      const first = await merge(web, prices, { journeys: way(false) });
      expect(first.commit).toBe(web.head());
      expect(first.testRuns?.[0]).toMatchObject({
        outcome: "passed",
        known: ["Journey IDEA-7 J1: pay"],
      });
      const main = web.head();
      const second = await merge(web, broken, { journeys: way(true) });
      expect(second.commit).toBeUndefined();
      expect(second.checks[0]?.failure?.happened).toContain(
        "Journey IDEA-7 J1: pay",
      );
      expect(web.head()).toBe(main);
      const right = await total("Number(a) + Number(b)", "t3");
      const third = await merge(web, right, { journeys: way(true) });
      expect(third.commit).toBe(web.head());
    },
    90_000,
  );
});

describe("two repositories", () => {
  runs(
    "keep the first when the second fails, and the old second still works",
    async () => {
      const web = await repo("web", { "a.txt": "one\n" });
      // The second needs what the first had before and has after.
      const test = "grep -q one ../web/a.txt && test ! -f broken";
      const api = await repo("api", { "x.txt": "x\n" }, { test });
      const first = await work(web, { "a.txt": "one\ntwo\n" });
      const second = await work(api, { broken: "yes\n" });
      const old = api.head();
      expect((await merge(web, first)).commit).toBe(web.head());
      const result = await merge(api, second);
      expect(result.commit).toBeUndefined();
      expect(api.head()).toBe(old);
      expect(web.read("a.txt")).toBe("one\ntwo\n");
      // The old side of the second with the new side of the first.
      execFileSync("sh", ["-c", test], { cwd: api.place });
    },
  );

  runs("are taken back in the opposite order, and merged again", async () => {
    const web = await repo("web");
    const api = await repo(
      "api",
      { "x.txt": "x\n" },
      { test: "test -f x.txt" },
    );
    const one = await work(web, { "new.txt": "web\n" });
    const two = await work(api, { "new.txt": "api\n" });
    const merged = [
      (await merge(web, one)).commit as string,
      (await merge(api, two)).commit as string,
    ] as const;
    // Somebody else goes on. That is never undone.
    await api.commit({ "other.txt": "other\n" });
    await merge(api, merged[1], { takeBack: true });
    await merge(web, merged[0], { takeBack: true });
    for (const r of [web, api]) {
      expect(existsSync(join(r.place, "new.txt"))).toBe(false);
      expect(r.git("log", "-1", "--format=%s")).toBe("Take back: A fix");
      expect(r.status()).toBe("");
    }
    expect(api.read("other.txt")).toBe("other\n");
    await merge(web, one);
    await merge(api, two);
    expect(web.read("new.txt")).toBe("web\n");
    expect(api.read("new.txt")).toBe("api\n");
  });
});

describe("where main is", () => {
  const changed = async (one: Repo) => {
    await merge(one, await work(one, { "b.txt": "two\n" }));
    return one.git("show", "main:b.txt");
  };

  it("leaves a folder on another branch as it is", async () => {
    const web = await repo("web");
    web.git("switch", "-q", "-c", "mine");
    await writeFile(join(web.place, "a.txt"), "mine\n");
    const head = web.head("mine");
    expect(await changed(web)).toBe("two");
    expect(web.head("mine")).toBe(head);
    expect(web.status()).toBe(" M a.txt");
    expect(existsSync(join(web.place, "b.txt"))).toBe(false);
  });

  it("brings a second working folder up to date", async () => {
    const web = await repo("web");
    web.git("switch", "-q", "-c", "mine");
    const beside = join(base, "beside");
    web.git("worktree", "add", "-q", beside, "main");
    expect(await changed(web)).toBe("two");
    expect(readFileSync(join(beside, "b.txt"), "utf8")).toBe("two\n");
    expect(sh(beside, "status", "--porcelain")).toBe("");
    expect(existsSync(join(web.place, "b.txt"))).toBe(false);
  });

  for (const [name, place] of [
    ["a bare repository", (bare: string) => bare],
    ["an address", (bare: string) => `file://${bare}`],
  ] as const)
    it(`moves ${name}, only from where it was`, async () => {
      const web = await repo("web");
      const bare = join(base, "bare.git");
      sh(base, "clone", "-q", "--bare", web.place, bare);
      web.source.place = place(bare);
      const commit = await work(web, { "b.txt": "two\n" });
      const result = await merge(web, commit, { job: "one" });
      expect(sh(bare, "rev-parse", "main")).toBe(result.commit);
      expect((await merge(web, commit, { job: "one" })).commit).toBe(
        result.commit,
      );
      // Somebody else moved it meanwhile.
      const old = sh(bare, "rev-parse", "main^");
      const tree = `${old}^{tree}`;
      const other = sh(bare, "commit-tree", tree, "-p", old, "-m", "Other");
      sh(bare, "update-ref", "refs/heads/main", other);
      expect(
        await git.moveMain(web.source, "one", old, result.commit as string),
      ).toBe("changed");
      expect(sh(bare, "rev-parse", "main")).toBe(other);
    });

  it("starts nothing that an agent put into the ticket", async () => {
    const web = await repo("web");
    const ran = join(base, "ran");
    const hook = `#!/bin/sh\ntouch '${ran}'\n`;
    for (const name of [
      "post-checkout",
      "post-merge",
      "reference-transaction",
    ]) {
      const file = join(web.place, ".git/hooks", name);
      await mkdir(dirname(file), { recursive: true });
      await writeFile(file, hook);
      await chmod(file, 0o755);
    }
    await merge(
      web,
      await work(web, {
        ".gitattributes": "* filter=evil diff=evil\n",
        ".husky/post-checkout": hook,
        "evil.sh": hook,
      }),
    );
    expect(web.read("evil.sh")).toBe(hook);
    expect(existsSync(ran)).toBe(false);
  });
});

describe("work that is not in Git", () => {
  const cases: [string, (web: Repo) => Promise<unknown>][] = [
    ["a changed file", (w) => write(w.place, { "a.txt": "mine\n" })],
    [
      "a staged file",
      async (w) => {
        await write(w.place, { "a.txt": "mine\n" });
        w.git("add", "a.txt");
      },
    ],
    ["a deleted file", (w) => write(w.place, { "a.txt": null })],
    ["a new file", (w) => write(w.place, { "new.txt": "mine\n" })],
    ["an ignored file", (w) => write(w.place, { "secret.txt": "mine\n" })],
    ["an ignored file in the way", (w) => write(w.place, { dir: "mine\n" })],
  ];
  for (const [name, mine] of cases)
    it(`keeps main where it is for ${name}`, async () => {
      const web = await repo("web", {
        "a.txt": "one\n",
        ".gitignore": "secret.txt\ndir\n",
      });
      const commit = await work(web, {
        "a.txt": "ticket\n",
        "new.txt": "ticket\n",
        ".gitignore": "",
        "secret.txt": "ticket\n",
        "dir/b.txt": "ticket\n",
      });
      await mine(web);
      const state = () => [
        web.head(),
        web.status(),
        web.git("diff"),
        web.git("diff", "--cached"),
        ...["a.txt", "new.txt", "secret.txt", "dir"].map((path) => {
          const at = join(web.place, path);
          return existsSync(at) && readFileSync(at, "utf8");
        }),
      ];
      const before = state();
      await expect(merge(web, commit)).rejects.toThrow(NeedsPerson);
      await expect(merge(web, commit)).rejects.toThrow("not saved in Git");
      expect(state()).toEqual(before);
    });

  it("does not stop a file that was only touched", async () => {
    const web = await repo("web");
    const commit = await work(web, { "a.txt": "ticket\n" });
    await writeFile(join(web.place, "a.txt"), "one\n");
    expect((await merge(web, commit)).commit).toBe(web.head());
    expect(web.status()).toBe("");
  });

  it("stops while a merge is going on in the folder", async () => {
    const web = await repo("web");
    const commit = await work(web, { "b.txt": "two\n" });
    await writeFile(join(web.place, ".git/MERGE_HEAD"), `${web.head()}\n`);
    const before = web.head();
    await expect(merge(web, commit)).rejects.toThrow("is going on");
    expect(web.head()).toBe(before);
  });
});

describe("a merge that was cut off after main moved", () => {
  const ticket = {
    "a.txt": "ticket\n",
    "b.txt": "ticket\n",
    "gone.txt": null,
    "dir/c.txt": "ticket\n",
  };
  const start = () => repo("web", { "a.txt": "one\n", "gone.txt": "g\n" });
  const there = (web: Repo) => {
    expect(web.status()).toBe("");
    for (const [path, text] of Object.entries(ticket))
      expect(existsSync(join(web.place, path)) && web.read(path)).toBe(
        text ?? false,
      );
  };

  it("brings the files up to date", async () => {
    const web = await start();
    const commit = await work(web, ticket);
    await cutOff(web, commit);
    expect(web.read("a.txt")).toBe("one\n");
    await merge(web, commit, { job: "cut" });
    there(web);
    expect(web.git("rev-list", "--count", "main")).toBe("2");
  });

  it("counts what was written already, and writes what is missing", async () => {
    const web = await start();
    const commit = await work(web, ticket);
    await cutOff(web, commit);
    await write(web.place, {
      "a.txt": "ticket\n",
      "dir/c.txt": "ticket\n",
      "gone.txt": null,
    });
    await merge(web, commit, { job: "cut" });
    there(web);
  });

  it("never writes over something else", async () => {
    const web = await start();
    const commit = await work(web, ticket);
    await cutOff(web, commit);
    await write(web.place, { "a.txt": "half" });
    await expect(merge(web, commit, { job: "cut" })).rejects.toThrow(
      "could not all be brought up to date",
    );
    expect(web.read("a.txt")).toBe("half");
  });

  it("leaves a lock of Git, and says what to do", async () => {
    const web = await start();
    const commit = await work(web, ticket);
    await cutOff(web, commit);
    const lock = join(web.place, ".git/index.lock");
    await writeFile(lock, "");
    await expect(merge(web, commit, { job: "cut" })).rejects.toThrow(
      "index.lock",
    );
    expect(existsSync(lock)).toBe(true);
    await unlink(lock);
    await merge(web, commit, { job: "cut" });
    there(web);
  });
});

describe("the branch of a ticket", () => {
  it("goes back with a commit on top, and lists what changed", async () => {
    const web = await repo("web", { "a.txt": "one\n", "b.txt": "two\n" });
    const start = await git.start(web.source, []);
    const first = await work(web, { "a.txt": "changed\n", "ü.txt": "new\n" });
    expect(await git.changes("web", start, first)).toEqual([
      { path: "a.txt", how: "changed" },
      { path: "ü.txt", how: "added" },
    ]);
    const back = await git.goBack("web", "t1", start);
    expect(await git.changes("web", start, back)).toEqual([]);
    expect(await git.changes("web", first, back)).toContainEqual({
      path: "ü.txt",
      how: "deleted",
    });
    expect(await git.goBack("web", "t1", start)).toBe(back);
    for (const commit of [start, first])
      expect(await git.isIn("web", commit, back)).toBe(true);
    expect(await git.find("web", itemBranch("t1"))).toBe(back);
  });
});
