import { execFileSync, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readdir, realpath, rm } from "node:fs/promises";
import { type AddressInfo, connect, createServer, type Server } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { RunPart, RunRecipe } from "@asmodeus/contracts";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { spaceReady } from "../sandbox/ready.ts";
import { hasDocker, labelData } from "./database.ts";
import { createApps, DidNotStart, type Running } from "./run.ts";
import { repositories } from "./testing/checkout.ts";
import {
  go,
  page,
  python,
  servicesRecipe,
  tool,
  toolRecipe,
  website,
  websiteRecipe,
} from "./testing/samples.ts";

const mac = process.platform === "darwin";
const node = dirname(dirname(process.execPath));
const ask = (command: string, ...args: string[]) => {
  try {
    return execFileSync(command, args, {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 15_000,
    }).trim();
  } catch {
    return "";
  }
};

const space = await spaceReady();
const docker = await hasDocker(process.env);
const online = await new Promise<boolean>((done) => {
  const socket = connect({ host: "registry.npmjs.org", port: 443 });
  socket.setTimeout(3000, () => socket.destroy(new Error("late")));
  socket.on("connect", () => {
    socket.destroy();
    done(true);
  });
  socket.on("error", () => done(false));
});
const goRoot = ask("go", "env", "GOROOT");
const npm = ask("which", "npm");
// The Node that runs the tests may come without npm.
const toolchains = [node, ...(npm ? [dirname(dirname(npm))] : [])];

const missing = (...needs: [boolean, string][]) =>
  needs
    .filter(([there]) => !there)
    .map(([, name]) => name)
    .join(", ");
/** A group that says so when something it needs is missing. */
const group = (name: string, needs: [boolean, string][], tests: () => void) => {
  const without = missing([space.ready, "a closed space"], ...needs);
  describe
    .skipIf(without !== "")
    .concurrent(
      without ? `${name}: NOT TESTED without ${without}` : name,
      tests,
    );
};

let base = "";
let data = "";
let repos: ReturnType<typeof repositories>;
const opened: Running[] = [];
const servers: Server[] = [];

beforeAll(async () => {
  base = await realpath(await mkdtemp(join(tmpdir(), "apps-")));
  data = join(base, "data");
  await mkdir(data);
  repos = repositories(base, data);
});
afterAll(async () => {
  await Promise.allSettled(opened.map((one) => one.stop()));
  for (const server of servers) server.close();
  await rm(base, { recursive: true, force: true });
}, 60_000);

const apps = (change: Partial<Parameters<typeof createApps>[0]> = {}) =>
  createApps({
    data,
    env: process.env,
    toolchains: [...toolchains, ...(goRoot ? [goRoot] : [])],
    ...change,
  });
const open = async (
  recipe: RunRecipe,
  settings: Record<string, string> = {},
  from = apps(),
) => {
  const folders = await repos.checkOut(
    ...recipe.parts.map((p) => p.repositoryId),
  );
  const running = await from.open({ recipe, folders, settings });
  opened.push(running);
  return { running, folders };
};
const failure = async (wait: Promise<unknown>) => {
  const error = await wait.then(
    () => undefined,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(DidNotStart);
  return error as DidNotStart;
};
const fetched = async (address: string, init?: RequestInit) =>
  (await fetch(address, init)).text();
const portOf = (address: string) => Number(new URL(address).port);
const answering = (port: number) =>
  new Promise<boolean>((done) => {
    const socket = connect({ host: "localhost", port });
    socket.once("connect", () => {
      socket.destroy();
      done(true);
    });
    socket.once("error", () => done(false));
  });
const programs = (mark: string) =>
  ask("ps", "-Ao", "args")
    .split("\n")
    .filter((line) => line.trim() === `sleep ${mark}`).length;
const until = async (what: () => boolean | Promise<boolean>) => {
  for (let i = 0; i < 100 && !(await what()); i++)
    await new Promise((done) => setTimeout(done, 50));
  return what();
};
/** Stands for a real database, and counts who calls. */
const counter = async () => {
  let calls = 0;
  const server = createServer((socket) => {
    calls++;
    socket.destroy();
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  servers.push(server);
  const { port } = server.address() as AddressInfo;
  return { port, calls: () => calls };
};

const server = (repositoryId: string, change: Partial<RunPart> = {}) => ({
  repositoryId,
  kind: "opens" as const,
  start: "node server.js",
  settings: [],
  ...change,
});

group("a command line tool", [], () => {
  test("runs, answers its code and output, and has tests", async () => {
    await repos.commit("tool", tool);
    const token = "made-up-token-4711";
    const { running } = await open(toolRecipe, { TOKEN: token });
    const [part] = running.parts();
    expect(part).toMatchObject({ state: "done", code: 3 });
    expect(part?.output).toContain("2 + 3 = 5");
    expect(part?.output).toContain("token [covered]");
    expect(running.log()).not.toContain(token);
    expect(running.address).toBeUndefined();
    expect(await running.tests()).toEqual([
      { repositoryId: "tool", code: 0, output: "the tool is fine" },
    ]);
    await running.stop();
    await expect(running.tests()).rejects.toThrow("stopped");
  }, 30_000);
});

group("the walls between parts", [], () => {
  const probe = `
const { createServer } = require("node:http");
const fs = require("node:fs");
const net = require("node:net");
const tried = (what) => { try { what(); return "yes"; } catch { return "no"; } };
const reaches = (host, port) => new Promise((done) => {
  const socket = net.connect({ host, port: Number(port) });
  socket.setTimeout(1500, () => { socket.destroy(); done("no"); });
  socket.on("connect", () => { socket.destroy(); done("yes"); });
  socket.on("error", () => done("no"));
});
createServer(async (request, response) => {
  const asked = new URL(request.url, "http://localhost").searchParams;
  const path = asked.get("path");
  response.end(JSON.stringify(
    path ? {
      reads: tried(() => fs.readFileSync(path + "/server.js")),
      writes: tried(() => fs.writeFileSync(path + "/new", "x")),
      own: tried(() => fs.writeFileSync("new", "x")),
    } : asked.has("port") ? {
      reaches: await reaches("127.0.0.1", asked.get("port")),
    } : asked.has("internet") ? {
      reaches: await reaches("1.1.1.1", 443),
      proxy: process.env.HTTPS_PROXY ?? "none",
    } : {
      needs: process.env.OTHER ? await fetch(process.env.OTHER).then(() => "yes", () => "no") : "none",
      home: process.env.HOME,
    }));
// All addresses, as many servers do.
}).listen(process.env.PORT);
`;

  test("hold for folders, ports and the internet", async () => {
    await repos.commit("front", { "server.js": probe });
    await repos.commit("back", { "server.js": probe });
    const elsewhere = await counter();
    // A need may point to a part that starts later.
    const { running, folders } = await open({
      parts: [
        server("back"),
        server("front", {
          install: "true",
          needs: [{ repositoryId: "back", setting: "OTHER" }],
        }),
      ],
    });
    const [api, front] = running.parts().map((p) => p.address as string) as [
      string,
      string,
    ];
    expect(running.address).toBe(front);
    const get = async (address: string, query = "") =>
      JSON.parse(await fetched(`${address}/?${query}`));
    expect((await get(front)).needs).toBe("yes");
    for (const [from, other] of [
      [front, folders.back],
      [api, folders.front],
    ] as [string, string][]) {
      expect(await get(from, `path=${other}`)).toEqual({
        reads: "no",
        writes: "no",
        own: "yes",
      });
      expect((await get(from, `port=${elsewhere.port}`)).reaches).toBe("no");
      expect(await get(from, "internet")).toEqual({
        reaches: "no",
        proxy: "none",
      });
    }
    expect((await get(api, `port=${portOf(front)}`)).reaches).toBe("no");
    expect(existsSync(join(folders.back as string, "new"))).toBe(true);
    expect(elsewhere.calls()).toBe(0);
    await running.stop();
  }, 30_000);

  // What the app may reach, seen from inside: the way out lets through to the
  // host of the test environment and to no other.
  test("let only who needs it reach a test environment", async () => {
    const asks = `
const { createServer } = require("node:http");
const net = require("node:net");
const out = process.env.HTTPS_PROXY;
const allowed = (host) => new Promise((done) => {
  if (!out) return done("no way out");
  const way = new URL(out);
  const socket = net.connect({ host: way.hostname, port: Number(way.port) });
  socket.setTimeout(8000, () => { socket.destroy(); done("silent"); });
  socket.on("error", () => done("error"));
  socket.on("connect", () => {
    const who = way.username
      ? "Proxy-Authorization: Basic " + Buffer.from(decodeURIComponent(way.username) + ":" + decodeURIComponent(way.password)).toString("base64") + "\\r\\n"
      : "";
    socket.write("CONNECT " + host + ":443 HTTP/1.1\\r\\nHost: " + host + ":443\\r\\n" + who + "\\r\\n");
  });
  socket.once("data", (data) => { socket.destroy(); done(String(data).split(" ")[1]); });
});
createServer(async (request, response) => {
  response.end(JSON.stringify({
    address: process.env.OTHER ?? "none",
    named: await allowed("billing.test.invalid"),
    other: await allowed("other.test.invalid"),
  }));
}).listen(process.env.PORT);
`;
    await repos.commit("shop", { "server.js": asks });
    await repos.commit("apart", { "server.js": asks });
    await repos.commit("billing", { "server.js": "process.exit(1)" });
    const recipe = {
      parts: [
        server("billing"),
        server("apart"),
        server("shop", {
          needs: [{ repositoryId: "billing", setting: "OTHER" }],
        }),
      ],
    };
    const folders = await repos.checkOut("billing", "apart", "shop");
    const running = await apps().open({
      recipe,
      folders,
      settings: {},
      elsewhere: { billing: "https://billing.test.invalid" },
    });
    opened.push(running);
    const [, apart, shop] = running.parts();
    const seen = async (address: string | undefined) =>
      JSON.parse(await fetched(address as string));
    const near = await seen(shop?.address);
    expect(near.address).toBe("https://billing.test.invalid");
    // The name leads nowhere, so the way out tries it and does not get there.
    expect(near.named).not.toBe(near.other);
    expect(near.other).toBe("403");
    expect((await seen(apart?.address)).named).toBe("no way out");
    await running.stop();
  }, 60_000);

  test("do not keep two parts from sharing a SQLite file", async () => {
    const note = `
const { DatabaseSync } = require("node:sqlite");
const db = new DatabaseSync(process.env.DB);
if (process.argv[2] === "migrate") db.exec("create table notes (text text)");
if (process.argv[2] === "write") db.exec("insert into notes values ('shared')");
if (process.argv[2] === "read") console.log(db.prepare("select text from notes").get().text);
`;
    await repos.commit("writer", { "db.js": note });
    await repos.commit("reader", { "db.js": note });
    const database = { kind: "sqlite" as const, setting: "DB" };
    const { running } = await open(
      {
        parts: [
          {
            repositoryId: "writer",
            kind: "command",
            start: "node db.js write",
            settings: ["DB"],
            database: { ...database, migrate: "node db.js migrate" },
          },
          {
            repositoryId: "reader",
            kind: "command",
            start: "node db.js read",
            settings: [],
            database,
          },
        ],
      },
      { DB: "/nowhere/real.sqlite" },
    );
    expect(running.parts()[1]?.output).toContain("shared");
    expect(running.testsOnly).toBeUndefined();
    await running.stop();
  }, 30_000);
});

group("an app that does not start", [], () => {
  const secret = "made-up-password-9182";
  const settings = { API_PASSWORD: secret };
  const script = `
console.log("install sees " + process.env.API_PASSWORD);
if (process.argv[2] !== "install") {
  for (let i = 1; i <= 30; i++) console.log("line " + i);
  console.error("cannot log in with " + process.env.API_PASSWORD);
  console.error("key sk-made-up-made-up-made-up");
  if (process.argv[2] === "wait") setInterval(() => {}, 1000);
  else process.exit(1);
}
`;
  const part = (change: Partial<RunPart>) => ({
    parts: [
      server("broken", { settings: ["API_PASSWORD"], ...change }) as RunPart,
    ],
  });

  beforeAll(async () => {
    if (space.ready) await repos.commit("broken", { "server.js": script });
  });

  test.each([
    ["install", { install: "node server.js" }],
    // The text is never written, so that nothing else can seem to be the app.
    ["start", { install: "node server.js install", readyWhen: "never" }],
    ["ready", { start: "node server.js wait", readyWhen: "never written" }],
    [
      "migrate",
      {
        database: {
          kind: "sqlite" as const,
          setting: "DB",
          migrate: "node server.js",
        },
      },
    ],
  ])(
    "says the part, the step %s and the last lines",
    async (step, change) => {
      // Only the one that waits needs a short limit. A busy computer can take
      // seconds until a program has ended.
      const ready = step === "ready" ? 3000 : 20_000;
      const from = apps({ limits: { ready } });
      const folders = await repos.checkOut("broken");
      const error = await failure(
        from.open({ recipe: part(change), folders, settings }),
      );
      expect(error).toMatchObject({ part: "broken", step });
      expect(error.lines).toHaveLength(20);
      expect(error.message).toContain("line 30");
      expect(error.message).toContain("broken");
      expect(error.message).not.toContain(secret);
      expect(error.message).not.toContain("sk-made-up");
      // Installing is given no settings.
      if (step === "install")
        expect(error.message).not.toContain("sees [covered]");
      expect(existsSync(folders.broken as string)).toBe(false);
    },
    30_000,
  );

  test("is refused when a folder is not the runner's own", async () => {
    await expect(
      apps().open({ recipe: part({}), folders: { broken: base } }),
    ).rejects.toThrow("data folder");
    expect(existsSync(base)).toBe(true);
  });
});

group("stopping", [], () => {
  const left = (mark: string) => `
const { spawn } = require("node:child_process");
const fs = require("node:fs");
// One that leaves the group and the session of the app.
spawn("sleep", ["${mark}"], { detached: true, stdio: "ignore" }).unref();
fs.mkdirSync(process.env.HOME + "/locked/inside", { recursive: true });
fs.chmodSync(process.env.HOME + "/locked", 0o500);
require("node:http").createServer((_, r) => r.end("here")).listen(process.env.PORT);
`;

  test("leaves nothing, also when asked twice", async () => {
    const mark = `6${process.pid % 1000}.25`;
    await repos.commit("stays", { "server.js": left(mark) });
    const { running, folders } = await open({ parts: [server("stays")] });
    const port = portOf(running.address as string);
    expect(await fetched(running.address as string)).toBe("here");
    expect(await until(() => programs(mark) === 1)).toBe(true);
    await Promise.all([running.stop(), running.stop()]);
    await running.stop();
    expect(await until(() => programs(mark) === 0)).toBe(true);
    expect(await answering(port)).toBe(false);
    expect(existsSync(folders.stays as string)).toBe(false);
    expect(running.parts()[0]?.state).toBe("ended");
  }, 30_000);

  test("is not done to the app when its tests take too long", async () => {
    await repos.commit("slow", {
      "server.js": `require("node:http").createServer((_, r) => r.end("here")).listen(process.env.PORT);`,
    });
    const { running } = await open(
      { parts: [server("slow", { tests: "sleep 60" })] },
      {},
      apps({ limits: { tests: 500 } }),
    );
    expect((await running.tests())[0]).toMatchObject({ code: 124 });
    expect(await fetched(running.address as string)).toBe("here");
    await running.stop();
  }, 30_000);

  test("is not needed to see that a program has ended", async () => {
    await repos.commit("dies", {
      "server.js": `require("node:http").createServer((q, r) => { r.end("bye"); if (q.url === "/end") setTimeout(() => process.exit(7), 50); }).listen(process.env.PORT);`,
    });
    const { running } = await open({ parts: [server("dies")] });
    expect(running.parts()[0]?.state).toBe("running");
    await fetched(`${running.address}/end`);
    expect(await until(() => running.parts()[0]?.state === "ended")).toBe(true);
    expect(running.parts()[0]?.code).toBe(7);
    await running.stop();
  }, 30_000);

  test("is done by the next runner for one that was killed", async () => {
    const mark = `7${process.pid % 1000}.25`;
    await repos.commit("killed", { "server.js": left(mark) });
    const own = join(base, "killed-data");
    await mkdir(own);
    const there = repositories(join(base, "killed-sources"), own);
    await there.commit("killed", { "server.js": left(mark) });
    const folders = await there.checkOut("killed");
    const asked = { recipe: { parts: [server("killed")] }, folders };
    const script = join(
      dirname(fileURLToPath(import.meta.url)),
      "testing/killed.ts",
    );
    const runner = spawn(
      process.execPath,
      [script, own, toolchains.join(":"), JSON.stringify(asked)],
      { stdio: ["ignore", "pipe", "inherit"] },
    );
    await new Promise<void>((done, failed) => {
      runner.stdout.once("data", () => done());
      runner.once("exit", () => failed(new Error("It did not open.")));
    });
    expect(await until(() => programs(mark) === 1)).toBe(true);
    runner.kill("SIGKILL");
    await new Promise((done) => runner.once("exit", done));
    // On Linux the space ends with its runner.
    if (mac) expect(programs(mark)).toBe(1);
    await createApps({ data: own, env: process.env }).endLeft();
    expect(await until(() => programs(mark) === 0)).toBe(true);
    expect(await readdir(join(own, "apps"))).toEqual([]);
    expect(existsSync(folders.killed as string)).toBe(false);
  }, 40_000);
});

group("without Docker", [], () => {
  test("an app with Postgres has tests only", async () => {
    await repos.commit("stored", { "server.js": "" });
    const { running } = await open(
      {
        parts: [
          {
            repositoryId: "stored",
            kind: "opens",
            start: "node server.js",
            tests:
              "node -e 'console.log(process.env.DATABASE_URL ?? \"none\")'",
            settings: ["DATABASE_URL"],
            database: { kind: "postgres", setting: "DATABASE_URL" },
          },
        ],
      },
      { DATABASE_URL: "postgres://db.invalid/live" },
      apps({ env: { PATH: "/nowhere" } }),
    );
    expect(running.testsOnly?.reason).toBe(
      "Postgres needs Docker on this computer.",
    );
    expect((await running.tests())[0]?.output).toBe("none");
    await running.stop();
  }, 30_000);
});

const withPostgres: [boolean, string][] = [
  [docker, "Docker"],
  [online, "the network"],
  [npm !== "", "npm"],
];

group("a website with a Postgres database", withPostgres, () => {
  beforeAll(async () => {
    if (space.ready && docker && online) await repos.commit("website", website);
  });
  const containers = (label = data) =>
    ask("docker", "ps", "-aq", "--filter", `label=${labelData}=${label}`)
      .split("\n")
      .filter(Boolean);

  test("runs twice at once and never opens the real database", async () => {
    const real = await counter();
    const address = `postgres://me:made-up-pass@127.0.0.1:${real.port}/live`;
    const settings = { DATABASE_URL: address, FIXED_PORT: String(real.port) };
    const [a, b] = await Promise.all([
      open(websiteRecipe, settings),
      open(websiteRecipe, settings),
    ]);
    const first = a.running.address as string;
    const second = b.running.address as string;
    expect(portOf(first)).not.toBe(portOf(second));
    expect(a.running.log()).toMatch(/migrated 1\.sql[\s\S]*migrated 2\.sql/);
    expect(await fetched(`${first}/one`, { method: "POST" })).toBe(
      '[{"text":"one","done":false}]',
    );
    expect(await fetched(second)).toBe("[]");
    expect(containers().length).toBeGreaterThanOrEqual(2);
    const [result] = await a.running.tests();
    expect(result).toMatchObject({ code: 0 });
    expect(result?.output).toContain("superuser false");
    expect(a.running.log()).toContain("fixed address:");
    expect(a.running.log()).not.toContain("made-up-pass");
    await Promise.all([a.running.stop(), b.running.stop()]);

    // In another setting it cannot be replaced: only the tests run.
    const other = await open(websiteRecipe, {
      ...settings,
      REPORTS_URL: address,
    });
    expect(other.running.testsOnly?.settings).toEqual(["REPORTS_URL"]);
    expect(other.running.testsOnly?.reason).not.toContain("made-up-pass");
    expect(other.running.address).toBeUndefined();
    expect(other.running.parts()[0]?.state).toBe("not started");
    const [tests] = await other.running.tests();
    expect(tests).toMatchObject({ code: 0 });
    expect(tests?.output).toContain("other setting undefined");
    await other.running.stop();
    expect(containers()).toEqual([]);
    expect(real.calls()).toBe(0);
  }, 180_000);

  test("is cleaned up after a killed runner, and nothing else is", async () => {
    const own = join(base, "killed-website");
    await mkdir(own);
    const there = repositories(join(base, "website-sources"), own);
    await there.commit("website", website);
    const folders = await there.checkOut("website");
    const another = join(base, "another");
    const foreign = ask(
      "docker",
      "run",
      "--detach",
      "--rm",
      "--label",
      `${labelData}=${another}`,
      "--entrypoint",
      "sleep",
      "postgres:17-alpine",
      "120",
    );
    try {
      const script = join(
        dirname(fileURLToPath(import.meta.url)),
        "testing/killed.ts",
      );
      const runner = spawn(
        process.execPath,
        [
          script,
          own,
          toolchains.join(":"),
          JSON.stringify({ recipe: websiteRecipe, folders }),
        ],
        { stdio: ["ignore", "pipe", "inherit"] },
      );
      await new Promise<void>((done, failed) => {
        runner.stdout.once("data", () => done());
        runner.once("exit", () => failed(new Error("It did not open.")));
      });
      runner.kill("SIGKILL");
      await new Promise((done) => runner.once("exit", done));
      expect(containers(own)).toHaveLength(1);
      await createApps({ data: own, env: process.env }).endLeft();
      expect(containers(own)).toEqual([]);
      expect(containers(another)).toHaveLength(1);
    } finally {
      ask("docker", "rm", "--force", foreign);
    }
  }, 180_000);
});

group(
  "a page with a Go and a Python service",
  [
    [online, "the network"],
    [goRoot !== "", "Go"],
    [npm !== "", "npm"],
  ],
  () => {
    test("answers a request that goes through all three", async () => {
      await repos.commit("worker", python);
      await repos.commit("api", go);
      await repos.commit("page", page);
      const { running } = await open(servicesRecipe);
      const address = running.address as string;
      expect(await fetched(`${address}/api/`)).toBe("go and python");
      expect(await fetched(`${address}/src/main.jsx`)).toContain("createRoot");
      expect(running.parts().map((p) => p.state)).toEqual([
        "running",
        "running",
        "running",
      ]);
      await running.stop();
      expect(await answering(portOf(address))).toBe(false);
    }, 180_000);
  },
);
