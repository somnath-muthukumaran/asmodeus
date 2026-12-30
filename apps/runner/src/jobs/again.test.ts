// Tests that a person asks to run again, with a runner of its own and a server
// that is made up.
import { execFileSync, spawn } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { link, mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { material } from "../briefing/testing.ts";
import { spaceReady } from "../sandbox/ready.ts";
import { collectPictures, largestPicture } from "./pictures.ts";

const ready = await spaceReady();
const roots: string[] = [];
const closing: (() => unknown)[] = [];
afterEach(async () => {
  for (const close of closing.splice(0)) await close();
  for (const root of roots.splice(0))
    await rm(root, { recursive: true, force: true, maxRetries: 3 });
});
const folder = async () => {
  const one = await mkdtemp(join(tmpdir(), "again-"));
  roots.push(one);
  return one;
};
const png = Buffer.from("\x89PNG\r\n\x1a\nrest", "latin1");

describe("the pictures of a run", () => {
  it("are new files that are pictures, never one outside the folder", async () => {
    const root = await folder();
    const work = join(root, "work");
    const outside = join(root, "outside");
    await mkdir(join(work, "shots/node_modules"), { recursive: true });
    await mkdir(join(work, ".git"));
    await mkdir(outside);
    await writeFile(join(outside, "secret.png"), png);
    const write = (path: string, bytes: Buffer | string = png) =>
      writeFile(join(work, path), bytes);
    await write("shots/z.png");
    await write(
      "shots/b-failed.jpg",
      Buffer.from("\xff\xd8\xff\xe0", "latin1"),
    );
    await write("shots/c.webp", "RIFF0000WEBPVP8 ");
    await write("shots/text.png", "not a picture");
    await write("shots/kept.png");
    await write("shots/node_modules/n.png");
    await write(".git/g.png");
    await write(
      "shots/big.png",
      Buffer.concat([png, Buffer.alloc(largestPicture)]),
    );
    await symlink(join(outside, "secret.png"), join(work, "shots/out.png"));
    await symlink(outside, join(work, "linked"));
    await link(join(outside, "secret.png"), join(work, "shots/twice.png"));

    const found = await collectPictures([
      { folder: work, committed: new Set(["shots/kept.png"]) },
    ]);
    expect(found.map((one) => one.name)).toEqual([
      "shots/b-failed.jpg",
      "shots/c.webp",
      "shots/z.png",
    ]);
  });

  it("are at most twenty, the failed ones first", async () => {
    const work = await folder();
    for (let i = 0; i < 30; i++) await writeFile(join(work, `a${i}.png`), png);
    await writeFile(join(work, "z-diff.png"), png);
    const found = await collectPictures([
      { folder: work, committed: new Set(), before: "web/" },
    ]);
    expect(found).toHaveLength(20);
    expect(found[0]?.name).toBe("web/z-diff.png");
  });
});

const child = fileURLToPath(new URL("./testing/child.ts", import.meta.url));

/** A server that gives out one job that only runs the tests. */
async function world() {
  const root = await folder();
  const at = (path: string) => join(root, path);
  await mkdir(at("person"));
  const git = (...args: string[]) =>
    execFileSync(
      "git",
      [
        "-C",
        at("person"),
        "-c",
        "user.name=T",
        "-c",
        "user.email=t@t.test",
        ...args,
      ],
      { encoding: "utf8" },
    ).trim();
  git("init", "-q", "-b", "main");
  await writeFile(at("person/a.txt"), "one\n");
  git("add", "-A");
  git("commit", "-q", "-m", "Start");
  git("checkout", "-q", "-b", "ticket");
  await writeFile(at("person/a.txt"), "two\n");
  git("commit", "-q", "-am", "Work");
  const commit = git("rev-parse", "HEAD");
  git("checkout", "-q", "main");
  await writeFile(at("session"), "s");
  await writeFile(at("record"), "");

  const state = {
    delivery: 1,
    waiting: true,
    end: undefined as string | undefined,
    paused: false,
  };
  const reports: { send: string; body: Record<string, unknown> }[] = [];
  const pictures: { name: string; type: string; bytes: Buffer }[] = [];
  const job = () => ({
    id: "j",
    delivery: state.delivery,
    size: "standard",
    repositoryId: "web",
    testsOnly: true,
    startCommits: [{ repositoryId: "web", commit }],
    messages: [],
  });
  const read = async (request: IncomingMessage) => {
    const parts: Buffer[] = [];
    for await (const part of request) parts.push(part as Buffer);
    return Buffer.concat(parts);
  };
  const server = createServer(async (request, response) => {
    const url = new URL(request.url ?? "", "http://here");
    const bytes = await read(request);
    const answer = (value?: unknown) => {
      response.writeHead(value === undefined ? 204 : 200);
      response.end(value === undefined ? undefined : JSON.stringify(value));
    };
    const path = url.pathname;
    if (path === "/jobs/take") {
      if (!state.waiting) return answer();
      state.waiting = false;
      return answer({
        token: "t",
        job: job(),
        stageRun: { stage: "testing", itemId: "item" },
      });
    }
    if (path === "/jobs/by-hand") return answer({ jobs: [] });
    if (path.endsWith("/renew"))
      return answer({
        paused: state.paused,
        job: { ...job(), ...(state.end ? { end: state.end } : {}) },
      });
    if (path.endsWith("/material"))
      return answer(
        material({
          repositories: [{ id: "web", name: "web", commands: {} } as never],
        }),
      );
    if (path.endsWith("/pictures")) {
      const name = url.searchParams.get("name") as string;
      expect(url.searchParams.get("delivery")).toBe(`${state.delivery}`);
      const type = request.headers["content-type"] as string;
      pictures.push({ name, type, bytes });
      return answer({ id: `p${pictures.length}`, name });
    }
    if (path.startsWith("/commands/"))
      reports.push({
        send: path.slice("/commands/".length),
        body: JSON.parse(bytes.toString()),
      });
    return answer({ upTo: 0 });
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  closing.push(() => server.close());
  const { port } = server.address() as AddressInfo;

  return {
    commit,
    state,
    reports,
    pictures,
    start(test: string) {
      const runner = spawn(
        process.execPath,
        [
          child,
          JSON.stringify({
            data: at("runner"),
            url: `http://127.0.0.1:${port}`,
            session: at("session"),
            record: at("record"),
            place: at("person"),
            agent: "works",
            commands: { test },
          }),
        ],
        { stdio: ["ignore", "ignore", "inherit"] },
      );
      closing.push(() => runner.kill("SIGKILL"));
      const ended = new Promise<void>((done) =>
        runner.once("exit", () => done()),
      );
      return {
        async kill(signal: NodeJS.Signals = "SIGTERM") {
          runner.kill(signal);
          await ended;
        },
      };
    },
    record: () => readFileSync(at("record"), "utf8"),
    left: () =>
      ["runner/work", "runner/apps"].flatMap((one) =>
        existsSync(at(one)) ? readdirSync(at(one)) : [],
      ),
  };
}

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));
async function until(what: () => unknown, limit = 60_000) {
  const end = Date.now() + limit;
  while (!what()) {
    if (Date.now() > end) throw new Error(`Not in time: ${what}`);
    await sleep(20);
  }
}
const sleepers = (seconds: number) => {
  try {
    return execFileSync("pgrep", ["-f", `^sleep ${seconds}$`], {
      encoding: "utf8",
    }).trim();
  } catch {
    return "";
  }
};

describe.skipIf(!ready.ready)("tests that run again", () => {
  const shot = `printf '\\211PNG\\r\\n\\032\\nx' > shot.png && echo all good`;

  it("run without an agent, and hand in the same commit", async () => {
    const w = await world();
    const runner = w.start(`grep -q two a.txt && ${shot}`);
    await until(() => w.reports.length === 1 && w.left().length === 0);
    await runner.kill();
    expect(w.reports[0]).toMatchObject({
      send: "hand-in",
      body: {
        commit: w.commit,
        checks: [],
        documents: [],
        usage: [],
        handover: { open: [], needs: [] },
        testRuns: [
          {
            repositoryId: "web",
            commit: w.commit,
            outcome: "passed",
            log: "all good",
            pictures: [{ id: "p1", name: "shot.png" }],
          },
        ],
      },
    });
    expect(w.pictures).toEqual([
      {
        name: "shot.png",
        type: "application/octet-stream",
        bytes: Buffer.from("\x89PNG\r\n\x1a\nx", "latin1"),
      },
    ]);
    expect(w.record()).not.toMatch(/^start/m);
  }, 90_000);

  for (const [n, how] of ["kill", "pause", "stop"].entries())
    it(`leave nothing behind and nothing twice after a ${how}`, async () => {
      const w = await world();
      const seconds = 700 + n + (process.pid % 100) * 10;
      let runner = w.start(`sleep ${seconds}`);
      await until(() => sleepers(seconds));
      if (how === "kill") {
        await runner.kill("SIGKILL");
        runner = w.start("echo again");
      } else if (how === "pause") w.state.paused = true;
      else w.state.end = "cancelled";
      await until(() => w.reports.length === 1 && w.left().length === 0);
      expect(w.reports[0]).toMatchObject({
        send: "broke-off",
        body: {
          why:
            how === "kill" ? "crashed" : how === "pause" ? "paused" : "stopped",
          usage: [],
        },
      });
      expect(sleepers(seconds)).toBe("");
      if (how === "kill") {
        Object.assign(w.state, { delivery: 2, waiting: true });
        await until(() => w.reports.length === 2 && w.left().length === 0);
        expect(w.reports[1]).toMatchObject({
          send: "hand-in",
          body: { testRuns: [{ outcome: "passed", log: "again" }] },
        });
      }
      await runner.kill();
      expect(w.reports).toHaveLength(how === "kill" ? 2 : 1);
      expect(w.record()).not.toMatch(/^start/m);
    }, 120_000);
});
