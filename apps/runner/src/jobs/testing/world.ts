// A real server with an app and a repository, in folders that are made up.
import {
  type ChildProcess,
  execFile,
  execFileSync,
  spawn,
} from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { availableParallelism, tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import type {
  BrokeOffCommand,
  CostLine,
  Decision,
  Document,
  Idea,
  Job,
  StageRun,
  Ticket,
} from "@asmodeus/contracts";
import { expect } from "vitest";
import type { Saved } from "../state.ts";
import type { Told } from "./child.ts";

const run = promisify(execFile);
const serverFolder = fileURLToPath(
  new URL("../../../../server", import.meta.url),
);
const child = fileURLToPath(new URL("./child.ts", import.meta.url));

export async function buildServer(): Promise<string> {
  const folder = await mkdtemp(join(tmpdir(), "jobs-server-"));
  await run(
    "go",
    ["build", "-o", `${folder}/`, ".", "./internal/testkit/testapp"],
    { cwd: serverFolder },
  );
  return folder;
}

/** A computer with few cores gets more time, and so does one of a check. */
export const slow = process.env.CI || availableParallelism() < 4 ? 4 : 1;

/** What every world of this file looks like, for the error of a test. */
const worlds = new Map<string, () => unknown>();
const picture = () =>
  [...worlds]
    .map(([root, look]) => {
      try {
        return `${root}: ${JSON.stringify(look())}`;
      } catch (error) {
        return `${root}: ${error}`;
      }
    })
    .join("\n");

export async function until<T>(
  what: () => T | undefined | false,
  limit = 20_000,
): Promise<T> {
  const end = Date.now() + limit * slow;
  for (;;) {
    const found = what();
    if (found) return found;
    if (Date.now() > end)
      throw new Error(`This did not happen in time: ${what}\n${picture()}`);
    await new Promise((done) => setTimeout(done, 25));
  }
}

// Each file of tests has ports of its own, and gives none out twice. So none
// takes that of a server that is about to start, or to start again.
let port =
  20_000 +
  (Number(process.env.VITEST_POOL_ID ?? 0) % 20) * 500 +
  Math.floor(Math.random() * 300);

async function freePort(): Promise<number> {
  for (;;) {
    port++;
    const free = await new Promise<boolean>((done) => {
      const server = createServer()
        .once("error", () => done(false))
        .listen(port, "127.0.0.1", () => server.close(() => done(true)));
    });
    if (free) return port;
  }
}

export async function createWorld(
  programs: string,
  /** Starts an idea that goes as far as its tickets, and not the ticket. */
  { idea = false, places = 0 } = {},
) {
  const root = await mkdtemp(join(tmpdir(), "jobs-"));
  const at = (path: string) => join(root, path);
  await mkdir(at("person"));
  await mkdir(at("server"));
  await writeFile(at("person/a.txt"), "one\n");
  if (places) {
    // The same change in many files, of which some are special.
    await mkdir(at("person/texts"));
    for (let i = 0; i < places; i++)
      await writeFile(at(`person/texts/${i}.md`), `Text ${i}\nHallo Sie\n`);
    await writeFile(at("person/other.md"), "Hallo Sie\n");
    await writeFile(at("person/words.txt"), "Sie\n");
  }
  await writeFile(at("record"), "");
  const git = (dir: string, ...args: string[]) =>
    execFileSync(
      "git",
      [
        "-C",
        at(dir),
        "-c",
        "user.name=T",
        "-c",
        "user.email=t@t.test",
        ...args,
      ],
      { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] },
    ).trim();
  git("person", "init", "-q", "-b", "main");
  git("person", "add", "-A");
  git("person", "commit", "-q", "-m", "Start");
  const commit = git("person", "rev-parse", "HEAD");
  const { stdout } = await run(join(programs, "testapp"), [
    at("server"),
    at("person"),
    commit,
  ]);
  const { app, repository } = JSON.parse(stdout);

  const port = await freePort();
  const url = `http://127.0.0.1:${port}`;
  const processes = new Set<ChildProcess>();
  let server: ChildProcess;
  const startServer = async () => {
    server = spawn(join(programs, "server"), [], {
      env: {
        ASMODEUS_DATA: at("server"),
        ASMODEUS_ADDRESS: `127.0.0.1:${port}`,
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    processes.add(server);
    let problem = "";
    server.stderr?.on("data", (chunk) => {
      problem += chunk;
    });
    await new Promise<void>((done, failed) => {
      server.stdout?.once("data", () => done());
      server.once("close", (code, signal) =>
        failed(new Error(`The server ended: ${code ?? signal} ${problem}`)),
      );
    });
    return server.pid as number;
  };
  let serverPid = await startServer();

  const post = async <T>(
    path: string,
    body: unknown,
    method = "POST",
  ): Promise<T> => {
    const response = await fetch(url + path, {
      method,
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${readFileSync(at("server/session"), "utf8").trim()}`,
      },
      body: JSON.stringify(body),
    });
    const text = await response.text();
    if (!response.ok) throw new Error(text);
    return JSON.parse(text);
  };
  const fix = () =>
    post<Ticket>("/tickets", {
      appId: app,
      title: "A fix",
      kind: "bug",
      path: places ? "batch" : "quick_fix",
      note: { text: "It is wrong", where: "a.txt", howToCheck: "Look" },
    });
  const ticket = await fix();
  const command = (name: string, more: Record<string, unknown> = {}) =>
    post(`/commands/${name}`, {
      commandId: randomUUID(),
      itemKind: "ticket",
      itemId: ticket.id,
      ...more,
    });
  if (idea) {
    const { id } = await post<Idea>("/ideas", {
      appId: app,
      title: "Pay later",
      problem: "Some cannot pay at once",
    });
    await command("start", {
      itemKind: "idea",
      itemId: id,
      until: "plan_price",
    });
  } else await command("start");

  const query = <T>(sql: string) => {
    const file = new DatabaseSync(at("server/asmodeus.db"), { readOnly: true });
    try {
      return file.prepare(sql).all() as T[];
    } finally {
      file.close();
    }
  };
  const objects = <T>(kind: string) =>
    query<{ body: Uint8Array | string }>(
      `SELECT body FROM objects WHERE kind = '${kind}' ORDER BY rowid`,
    ).map(
      ({ body }) => JSON.parse(Buffer.from(body as string).toString()) as T,
    );

  const saved = (): Saved =>
    existsSync(at("runner/jobs.json"))
      ? JSON.parse(readFileSync(at("runner/jobs.json"), "utf8"))
      : { working: {}, outbox: [] };

  worlds.set(root, () => ({
    record: readFileSync(at("record"), "utf8").trim().split("\n").slice(-12),
    jobs: objects<Job>("job").map((j) => [j.delivery, j.end, j.brokeOff]),
    cards: objects<Decision>("decision").map((d) => [d.kind, d.state]),
    outbox: saved().outbox.map((one) => one.send),
    working: Object.keys(saved().working),
  }));

  return {
    root,
    outbox: () => saved().outbox.length,
    /** Whether the runner has written the result of the build to the disk. */
    savedResult() {
      const { working, outbox } = saved();
      const { id } = objects<Job>("job")[0] as Job;
      return (
        working[id]?.result !== undefined ||
        outbox.some((one) => one.jobId === id && one.send === "hand-in") ||
        objects<Job>("job")[0]?.end === "handed_in"
      );
    },
    url,
    ticket,
    command,
    repository: repository as string,
    /** One more ticket like the first. */
    async add() {
      const one = await fix();
      await command("start", { itemId: one.id });
      return one;
    },
    /** Says yes to every ticket that waits to be accepted. */
    async accept() {
      for (const card of objects<Decision>("decision")) {
        if (card.state !== "waiting" || card.kind !== "accept") continue;
        await post("/commands/decide", {
          commandId: randomUUID(),
          decisionId: card.id,
          answer: "yes",
          note: "Checked",
          versions: card.versions,
          commits: card.commits,
        });
        await post("/commands/start-now", {
          commandId: randomUUID(),
          decisionId: card.id,
        });
      }
    },
    /** Says yes to all that waits. */
    async yes() {
      for (const card of objects<Decision>("decision")) {
        if (card.state !== "waiting") continue;
        await post("/commands/decide", {
          commandId: randomUUID(),
          decisionId: card.id,
          answer: "yes",
          versions: card.versions,
          commits: card.commits,
        });
        await post("/commands/start-now", {
          commandId: randomUUID(),
          decisionId: card.id,
        });
      }
    },
    idea: () => objects<Idea>("idea")[0],
    runs: () => objects<StageRun>("stage_run"),
    documents: () => objects<Document>("document"),
    jobs: () => objects<Job>("job"),
    tickets: () => objects<Ticket>("ticket"),
    git,
    get serverPid() {
      return serverPid;
    },
    /** What a person does with the job of the build. */
    onJob: (name: string, more: Record<string, unknown> = {}) =>
      post(`/commands/${name}`, {
        commandId: randomUUID(),
        jobId: (objects<Job>("job")[0] as Job).id,
        ...more,
      }),
    post,
    async restartServer() {
      serverPid = await startServer();
    },
    serverEnded: () =>
      new Promise<void>((done) => {
        if (server.exitCode !== null || server.signalCode) done();
        else server.once("exit", () => done());
      }),
    startRunner(told: Partial<Told> & Pick<Told, "agent">) {
      const all: Told = {
        data: at("runner"),
        url,
        session: at("server/session"),
        record: at("record"),
        place: at("person"),
        ...told,
      };
      const runner = spawn(process.execPath, [child, JSON.stringify(all)], {
        stdio: ["ignore", "ignore", "inherit"],
      });
      processes.add(runner);
      const ended = new Promise<void>((done) =>
        runner.once("exit", () => done()),
      );
      return {
        pid: runner.pid as number,
        ended,
        async close() {
          runner.kill("SIGTERM");
          await ended;
        },
      };
    },
    record: () => readFileSync(at("record"), "utf8").trim().split("\n"),
    starts: () =>
      readFileSync(at("record"), "utf8").match(/^start$/gm)?.length ?? 0,
    /** The first job, which is the build. */
    job: () => objects<Job>("job")[0] as Job,
    decisions: () => objects<Decision>("decision"),
    costs: () => objects<CostLine>("cost_line"),
    cards: () =>
      objects<Decision>("decision").filter((d) => d.state === "waiting"),
    reports: () =>
      query<{ delivery: number; body: Uint8Array | string }>(
        "SELECT delivery, body FROM reports ORDER BY rowid",
      )
        .map(
          ({ body }) =>
            JSON.parse(
              Buffer.from(body as string).toString(),
            ) as BrokeOffCommand,
        )
        // The logs of the runs are kept beside the reports.
        .filter((one) => !!(one as { commandId?: string }).commandId),
    /** The commits of a branch that agents made, the newest first. */
    commits(branch: string) {
      if (
        !existsSync(
          at(`runner/repositories/${repository}.git/refs/heads/${branch}`),
        )
      )
        return [];
      const all = git(
        `runner/repositories/${repository}.git`,
        "log",
        "--format=%H",
        `${commit}..refs/heads/${branch}`,
      );
      return all ? all.split("\n") : [];
    },
    files: (branch: string) =>
      git(
        `runner/repositories/${repository}.git`,
        "ls-tree",
        "-r",
        "--name-only",
        `refs/heads/${branch}`,
      ).split("\n"),
    /** Programs that agents started and that still run. */
    left: () =>
      (existsSync(at("runner/sleepers"))
        ? readFileSync(at("runner/sleepers"), "utf8").trim().split("\n")
        : []
      ).filter((pid) => {
        try {
          return (
            execFileSync("ps", ["-o", "stat=", "-p", pid], {
              encoding: "utf8",
            }).trim()[0] !== "Z"
          );
        } catch {
          return false;
        }
      }),
    async close() {
      worlds.delete(root);
      for (const one of processes) one.kill("SIGKILL");
      await rm(root, { recursive: true, force: true, maxRetries: 3 });
    },
  };
}

export type World = Awaited<ReturnType<typeof createWorld>>;

export const handedIn = (w: World) => w.job().end === "handed_in";

/** Checks that the build was handed in once, with one commit. */
export function expectOneResult(
  w: World,
  name: string,
  files = ["a.txt", "made.txt"],
) {
  const job = w.job();
  const results = w.reports().filter((one) => "handover" in one);
  expect(results, name).toHaveLength(1);
  expect(w.commits(`work/${w.ticket.id}`), name).toEqual([job.resultCommit]);
  expect(w.commits(`job/${job.id}`), name).toEqual([job.resultCommit]);
  expect(w.files(`work/${w.ticket.id}`), name).toEqual(files);
  expect(w.left(), name).toEqual([]);
}

/**
 * Does the same without a stop, to learn the steps, and then with a stop at
 * each of them, several at a time. A step is known by its name and by how often
 * it came: its place among all others is not the same each time.
 */
export async function everyStep(
  one: (told: { list: true } | { killAt: string }) => Promise<World>,
  known?: string[],
  most = 6,
) {
  const steps = known ?? listed(await one({ list: true }));
  const left = [...steps];
  const problems: unknown[] = [];
  // All of them end before the first problem counts, so that none is left.
  await Promise.all(
    Array.from({ length: most }, async () => {
      for (let killAt = left.shift(); killAt; killAt = left.shift())
        await one({ killAt }).catch((error) => problems.push(error));
    }),
  );
  if (problems.length) throw problems[0];
  return steps;
}
export const listed = (w: World) =>
  w
    .record()
    .filter((line) => line.startsWith("step "))
    .map((line) => line.slice(5));
export const killedAt = (w: World) =>
  w
    .record()
    .find((line) => line.startsWith("killed "))
    ?.slice(7);
