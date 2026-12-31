import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import type { ToolHere } from "@asmodeus/contracts";
import { afterAll, afterEach, beforeAll, expect, test, vi } from "vitest";
import type { Made } from "../jobs/index.ts";
import {
  buildServer,
  createWorld,
  handedIn,
  slow,
  until,
  type World,
} from "../jobs/testing/world.ts";
import type { Run, StartOptions, ToolKey } from "../providers/types.ts";
import { createMessageClient } from "./client.ts";
import { computerName, createTell, mostCopies, startJobs } from "./jobs.ts";
import { versions } from "./runner.ts";

/** A test key that a person kept for the app. */
const testKey = ["sk", "test", "madeUpForThisTest0123456789"].join("_");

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

const answer = `\`\`\`json
{"noTest": "A text only.", "done": ["Made the file"], "open": [], "needs": []}
\`\`\``;

/** A made-up agent that writes one file and hands in. */
function agent({ folder }: StartOptions): Run {
  writeFileSync(join(folder, "made.txt"), "made\n");
  return {
    id: "made-up",
    finished: Promise.resolve({ outcome: "done" }),
    usage: () => undefined,
    stop: async () => {},
    send: async () => {},
    steps: async () => [{ type: "text", text: answer, cursor: 1 }],
    onStep: () => () => {},
    reconnect: async () => {},
    close: async () => {},
  };
}

function made(checked: boolean) {
  const providers = {
    mayWork: vi.fn(async (tool: ToolKey) => checked && tool === "claude"),
    passedBefore: vi.fn(async () => false),
    check: vi.fn(),
    models: vi.fn(async () =>
      ["haiku", "sonnet", "opus"].map((family) => ({
        key: `claude-${family}-5`,
        name: family,
        about: "",
        efforts: [],
      })),
    ),
    prices: vi.fn(async () => []),
  };
  const tools = {
    start: vi.fn(async (run: StartOptions) => agent(run)),
    endLeft: async () => {},
  };
  return { providers, tools, made: { providers, tools } as unknown as Made };
}

async function runner(w: World, given: Made) {
  const app = {
    server: w.url,
    secret: readFileSync(join(w.root, "server/session"), "utf8").trim(),
    keys: () => [{ name: "PAY_KEY", value: testKey, host: "pay.invalid" }],
  };
  const server = createMessageClient({
    url: app.server,
    session: async () => app.secret,
    versions,
  });
  const lines: string[] = [];
  const jobs = await startJobs({
    app,
    data: join(w.root, "runner"),
    env: { PATH: process.env.PATH ?? "" },
    server,
    made: given,
    log: (text) => lines.push(text),
  });
  return { jobs, server, lines };
}

test(
  "takes a job of the app and hands it in",
  async () => {
    const w = await createWorld(programs);
    world = w;
    const one = made(true);
    const { jobs, lines } = await runner(w, one.made);
    await until(() => handedIn(w), 40_000);
    await jobs.close();
    // No test key is in a briefing, what an agent starts with, a log, a commit,
    // or what the server keeps, such as the costs.
    const { calls } = one.tools.start.mock;
    expect(JSON.stringify([calls, lines])).toContain("# Briefing");
    expect(JSON.stringify([calls, lines])).not.toContain(testKey);
    let files = 0;
    for (const file of readdirSync(w.root, {
      recursive: true,
      withFileTypes: true,
    })) {
      if (!file.isFile()) continue;
      files++;
      const path = join(file.parentPath, file.name);
      expect(readFileSync(path, "latin1").includes(testKey), path).toBe(false);
    }
    expect(files).toBeGreaterThan(10);
    // Git packs what it keeps, so it has to show it.
    const kept = join(w.root, "runner/repositories");
    const log = readdirSync(kept)
      .filter((name) => name.endsWith(".git"))
      .map((name) =>
        execFileSync("git", ["-C", join(kept, name), "log", "--all", "-p"], {
          encoding: "utf8",
        }),
      )
      .join();
    expect(log).toContain("made.txt");
    expect(log).not.toContain(testKey);
    expect(w.job().computer).toBe(computerName());
    expect(one.tools.start).toHaveBeenCalled();
    expect(one.providers.check).not.toHaveBeenCalled();
    const work = `refs/heads/work/${w.ticket.id}`;
    expect(w.files(work.slice("refs/heads/".length))).toContain("made.txt");
    const main = execFileSync(
      "git",
      ["-C", join(w.root, "person"), "log", "--oneline"],
      {
        encoding: "utf8",
      },
    );
    expect(main.trim().split("\n")).toHaveLength(1);
  },
  90_000 * slow,
);

test(
  "a tool that nobody checked gets no work, and is not tried",
  async () => {
    const w = await createWorld(programs);
    world = w;
    const one = made(false);
    const { jobs, server } = await runner(w, one.made);
    const reported: ToolHere[][] = [];
    const told = createTell({
      server: { toolsHere: async (all) => void reported.push(all) },
      tools: jobs.toolsHere,
    });
    await told.tell();
    await told.tell();
    await new Promise((done) => setTimeout(done, 5000));
    // It can be sent to the real server too.
    await server.toolsHere(reported[0] as ToolHere[]);
    await told.close();
    await jobs.close();
    expect(reported).toHaveLength(1);
    expect(reported[0]?.map((tool) => tool.ready)).toEqual([
      false,
      false,
      false,
    ]);
    expect(one.tools.start).not.toHaveBeenCalled();
    expect(one.providers.check).not.toHaveBeenCalled();
    expect(one.providers.models).not.toHaveBeenCalled();
    expect(handedIn(w)).toBe(false);
  },
  60_000 * slow,
);

test("after an update, a tool that had passed is checked again", async () => {
  const one = made(false);
  one.providers.passedBefore.mockResolvedValue(true);
  one.providers.check.mockResolvedValue({ state: "failed", reason: "no" });
  const { createToolsHere } = await import("../jobs/index.ts");
  const here = createToolsHere(one.providers as unknown as Made["providers"], {
    usedUntil: () => undefined,
    onlyAsked: true,
  });
  await here();
  expect(one.providers.check).toHaveBeenCalledTimes(3);
});

test("copies by cores and memory", () => {
  expect(mostCopies(2, 1e9)).toBe(1);
  expect(mostCopies(12, 16 * 2 ** 30)).toBe(4);
  expect(mostCopies(12, 4 * 2 ** 30)).toBe(2);
});
