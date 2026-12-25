// A runner of its own with a made-up agent, for the tests that kill it or the
// server at every step. It gets what to do as JSON.
import { type ChildProcess, spawn } from "node:child_process";
import {
  appendFileSync,
  existsSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import type { Ended, Run } from "../../providers/types.ts";
import { createGit } from "../git.ts";
import { createPlaces } from "../places.ts";
import { createServerClient } from "../server.ts";
import type { Result } from "../state.ts";
import { createWorker } from "../worker.ts";

export interface Told {
  data: string;
  url: string;
  session: string;
  /** Every start of the agent and every other event, one in each line. */
  record: string;
  place: string;
  /** Counts the steps, and kills this runner or the server at one of them. */
  killAt?: number;
  killServer?: number;
  agent:
    | "works"
    | "long"
    | "crashes"
    | "asks"
    | "refused"
    | "wakes"
    | "protected";
}

const told: Told = JSON.parse(process.argv[2] as string);
const note = (text: string) => appendFileSync(told.record, `${text}\n`);
const sleepers = join(told.data, "sleepers");

let steps = 0;
const at = (step: string) => {
  if (++steps !== told.killAt) return;
  note(`killed ${step}`);
  process.kill(told.killServer ?? process.pid, "SIGKILL");
  // The signal takes a moment, and nothing more may happen until then.
  if (!told.killServer) for (;;);
};

const usage = {
  provider: "claude",
  model: "made-up",
  size: "standard" as const,
  input: 1,
  output: 1,
  howKnown: "not_known" as const,
  coveredByPlan: false,
};

function agent(folder: string): Run {
  const starts = readFileSync(told.record, "utf8").match(/^start/gm)?.length;
  note("start");
  let resolve: (ended: Ended) => void = () => {};
  const finished = new Promise<Ended>((done) => {
    resolve = done;
  });
  writeFileSync(join(folder, "made.txt"), "made\n");
  if (told.agent === "protected") writeFileSync(join(folder, ".env"), "x");
  // A server that an agent leaves running.
  const left: ChildProcess = spawn("sleep", ["300"], {
    detached: true,
    stdio: "ignore",
  });
  left.unref();
  appendFileSync(sleepers, `${left.pid}\n`);
  let timer: NodeJS.Timeout | undefined;
  const fail = (reason: string) => resolve({ outcome: "failed", reason });
  if (told.agent === "crashes") fail("It broke.");
  else if (told.agent === "refused" && !starts) fail("429 Too Many Requests");
  else if (told.agent === "wakes" && (starts ?? 0) < 3) {
    let last = Date.now();
    timer = setInterval(() => {
      if (Date.now() - last > 600) fail("The connection was lost.");
      last = Date.now();
    }, 20);
  } else if (told.agent !== "long")
    timer = setTimeout(() => resolve({ outcome: "done" }), 30);
  return {
    id: "made-up",
    finished,
    usage: () => usage,
    stop: async () => resolve({ outcome: "stopped" }),
    async close() {
      clearInterval(timer);
      left.kill("SIGKILL");
    },
    send: async () => {},
    steps: async () => [],
    onStep: () => () => {},
    reconnect: async () => {},
  };
}

const worker = await createWorker({
  data: told.data,
  computer: "test",
  server: createServerClient({
    url: told.url,
    session: async () => readFileSync(told.session, "utf8"),
    versions: { base: "1", skills: "1", rules: "1" },
  }),
  git: createGit({ data: told.data }),
  repository: async (id) => ({
    id,
    name: "web",
    place: told.place,
    mainBranch: "main",
    protectedFiles: [".env*"],
  }),
  // Only the build is played. What follows it waits.
  brief: (given) =>
    given.stageRun.stage === "build"
      ? Promise.resolve({
          tool: "claude",
          model: "made-up",
          text: "",
          internet: "none",
          toolchains: [],
        })
      : new Promise(() => {}),
  read: async (): Promise<Result> =>
    told.agent === "asks"
      ? { kind: "ask", question: "Which one?", reason: "There are two." }
      : {
          kind: "done",
          documents: [{ type: "handover", content: "Done", facts: [] }],
          handover: { done: ["All"], open: [], needs: [] },
          checks: [],
        },
  tools: {
    start: async ({ folder }) => agent(folder),
    async endLeft() {
      if (!existsSync(sleepers)) return;
      for (const pid of readFileSync(sleepers, "utf8").split("\n"))
        try {
          if (pid) process.kill(Number(pid), "SIGKILL");
        } catch {}
    },
  },
  places: createPlaces({ most: 1, memory: async () => 2 ** 40 }),
  log: (text) => note(`log ${text}`),
  times: {
    ask: 50,
    tick: 50,
    idle: 50,
    longestIdle: 200,
    slept: 500,
    stop: 500,
  },
  at,
});
note("ready");
process.on("SIGTERM", async () => {
  await worker.close();
  note("closed");
  process.exit(0);
});
