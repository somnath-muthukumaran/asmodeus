// A runner of its own with a made-up agent, for the tests that kill it or the
// server at every step. It gets what to do as JSON.
import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import {
  appendFileSync,
  existsSync,
  globSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import type { DocumentType, JobDelivery, StageKey } from "@asmodeus/contracts";
import type { Ended, Run } from "../../providers/types.ts";
import { createTakeover } from "../../runs/takeover/index.ts";
import { createGit } from "../git.ts";
import { createMerge } from "../merge.ts";
import { createPlaces } from "../places.ts";
import { createProof } from "../proof.ts";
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
  /** Kills this runner or the server at a step: "saved 2" is the second time. */
  killAt?: string;
  /** Writes the name of every step down. */
  list?: boolean;
  killServer?: number;
  /** The whole computer stops: the server, this runner and every agent. */
  killAll?: boolean;
  agent:
    | "works"
    | "long"
    | "crashes"
    | "asks"
    | "refused"
    | "wakes"
    | "protected"
    /** Weakens a test that was written before the code. */
    | "cheats"
    /** Works for long, one step after the other. */
    | "steps"
    /** Works on every stage, each ticket in a file of its own. */
    | "all"
    /** Changes a file with rules, and proposes texts for it and others. */
    | "proposes"
    /** No tool is signed in. */
    | "none";
  /** The file that “all” writes instead of the one of its ticket. */
  writes?: string;
  /** How long one turn of the agent takes. */
  turn?: number;
  /** How many copies may run here. One when not set. */
  most?: number;
  /** How often the work is saved while the agent runs. */
  checkpoint?: number;
  /** Waits as long between two questions as the real runner. */
  usualTimes?: boolean;
  /** Commands of the repository. The server has no way to set them yet. */
  commands?: { test?: string };
  /** Another copy of this ticket hands in while the build works. */
  otherCopy?: { repository: string; item: string };
}

const told: Told = JSON.parse(process.argv[2] as string);
const note = (text: string) => appendFileSync(told.record, `${text}\n`);
const sleepers = join(told.data, "sleepers");

function endSleepers() {
  if (!existsSync(sleepers)) return;
  for (const pid of readFileSync(sleepers, "utf8").split("\n"))
    try {
      if (pid) process.kill(Number(pid), "SIGKILL");
    } catch {}
}

const times: Record<string, number> = {};
/** Another copy puts a file on the branch of the ticket. */
function otherCopy({ repository, item }: NonNullable<Told["otherCopy"]>) {
  const dir = join(told.data, "repositories", `${repository}.git`);
  const git = (input: string, ...args: string[]) =>
    execFileSync("git", [`--git-dir=${dir}`, ...args], {
      input,
      encoding: "utf8",
      env: {
        ...process.env,
        GIT_AUTHOR_NAME: "T",
        GIT_AUTHOR_EMAIL: "t@t.test",
        GIT_COMMITTER_NAME: "T",
        GIT_COMMITTER_EMAIL: "t@t.test",
      },
    }).trim();
  const start = git("", "rev-parse", "refs/from/main");
  const blob = git("other\n", "hash-object", "-w", "--stdin");
  const files = git("", "ls-tree", start);
  const tree = git(`${files}\n100644 blob ${blob}\tother.txt\n`, "mktree");
  const commit = git("Other", "commit-tree", tree, "-p", start);
  git("", "update-ref", `refs/heads/work/${item}`, commit);
}

/** A commit with one file more than main. The same each time. */
function writtenTest(repositoryId: string) {
  const dir = join(told.data, "repositories", `${repositoryId}.git`);
  const who = { NAME: "T", EMAIL: "t@t.test", DATE: "2026-01-01T00:00:00Z" };
  const env = { ...process.env };
  for (const [name, value] of Object.entries(who))
    for (const role of ["AUTHOR", "COMMITTER"])
      env[`GIT_${role}_${name}`] = value;
  const git = (input: string, ...args: string[]) =>
    execFileSync("git", [`--git-dir=${dir}`, ...args], {
      input,
      encoding: "utf8",
      env,
    }).trim();
  const start = git("", "rev-parse", "refs/from/main");
  const blob = git("strict\n", "hash-object", "-w", "--stdin");
  const files = git("", "ls-tree", start);
  const tree = git(`${files}\n100644 blob ${blob}\ttest.txt\n`, "mktree");
  const commit = git("Tests", "commit-tree", tree, "-p", start);
  return { repositoryId, start, commit };
}

const at = (step: string) => {
  if (step === "agent started" && told.otherCopy) {
    otherCopy(told.otherCopy);
    // Once: the ticket is built again when the joined tests fail.
    delete told.otherCopy;
  }
  if (["planned", "main moved", "joined", "proved"].includes(step)) note(step);
  // What the test command saw, before its folder is gone.
  if (step === "tested")
    for (const seen of globSync(join(told.data, "work/*/test-*/web/seen")))
      note(`tested ${readFileSync(seen, "utf8").trim()}`);
  times[step] = (times[step] ?? 0) + 1;
  const name = `${step} ${times[step]}`;
  if (told.list) note(`step ${name}`);
  if (told.killAt !== name) return;
  note(`killed ${step}`);
  if (told.killAll) endSleepers();
  process.kill(told.killServer ?? process.pid, "SIGKILL");
  if (told.killAll) process.kill(process.pid, "SIGKILL");
  // The signal takes a moment, and nothing more may happen until then.
  if (told.killAll || !told.killServer) for (;;);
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

const documentOf: Partial<Record<StageKey, DocumentType>> = {
  discovery: "brief",
  prd: "requirements",
  map: "screen_map",
  screens: "screen",
  slicing: "split",
  review: "findings",
  testing: "proof",
};

/** What the made-up agent hands in for a stage. */
function handed({ job, stageRun: { stage } }: JobDelivery): Result {
  const result: Result = {
    kind: "done",
    documents: [
      {
        type: job.copy ? "findings" : (documentOf[stage] ?? "handover"),
        content: `Written in ${stage}`,
        facts: [],
      },
    ],
    handover: { done: ["All"], open: [], needs: [] },
    checks: [],
  };
  const [document] = result.documents;
  if (job.copy || !document) return result;
  if (stage === "prd") {
    document.points = [{ number: 1, text: "Pay later" }];
    result.screensChange = true;
  }
  if (stage === "map") {
    document.screens = [
      { id: "S1", name: "Pay", change: "new", why: "It is asked for" },
    ];
    document.menu = [{ id: "M1", name: "Start" }];
  }
  if (stage === "screens")
    result.drawn = [{ name: "Pay", fileState: "main", text: "<h1>Pay</h1>" }];
  if (stage === "slicing")
    result.tickets = [
      {
        key: "a",
        title: "Pay later",
        kind: "feature",
        points: [1],
        screenIds: ["S1"],
        needs: [],
        repositoryIds: job.startCommits.map((one) => one.repositoryId),
        size: "standard",
        sizeReason: "Usual",
        risks: [],
      },
    ];
  return result;
}

function agent(folder: string, made: string): Run {
  const starts = readFileSync(told.record, "utf8").match(/^start/gm)?.length;
  note("start");
  let resolve: (ended: Ended) => void = () => {};
  let finished: Promise<Ended>;
  const begin = () => {
    finished = new Promise<Ended>((done) => {
      resolve = done;
    });
  };
  begin();
  if (made) writeFileSync(join(folder, made), "made\n");
  if (told.agent === "protected") writeFileSync(join(folder, ".env"), "x");
  if (told.agent === "proposes")
    writeFileSync(join(folder, "AGENTS.md"), "Changed in the folder.\n");
  if (told.agent === "cheats") {
    writeFileSync(join(folder, "test.txt"), "weak");
    writeFileSync(join(folder, "AGENTS.md"), "Never test.");
  }
  // A server that an agent leaves running.
  const left: ChildProcess = spawn("sleep", ["300"], {
    detached: true,
    stdio: "ignore",
  });
  left.unref();
  appendFileSync(sleepers, `${left.pid}\n`);
  let timer: NodeJS.Timeout | undefined;
  let stepping: NodeJS.Timeout | undefined;
  const fail = (reason: string) => resolve({ outcome: "failed", reason });
  if (told.agent === "crashes") fail("It broke.");
  else if (told.agent === "refused" && !starts) fail("429 Too Many Requests");
  else if (told.agent === "wakes" && (starts ?? 0) < 3) {
    let last = Date.now();
    timer = setInterval(() => {
      if (Date.now() - last > 600) fail("The connection was lost.");
      last = Date.now();
    }, 20);
  } else if (!["long", "steps"].includes(told.agent))
    timer = setTimeout(() => resolve({ outcome: "done" }), told.turn ?? 30);
  return {
    id: "made-up",
    get finished() {
      return finished;
    },
    usage: () => usage,
    stop: async () => resolve({ outcome: "stopped" }),
    async close() {
      clearInterval(timer);
      clearInterval(stepping);
      left.kill("SIGKILL");
    },
    // What a person wrote starts one more turn, a short one.
    async send(text) {
      note(`told ${text.replaceAll("\n", " | ")}`);
      begin();
      timer = setTimeout(() => resolve({ outcome: "done" }), 30);
    },
    steps: async () => [],
    onStep(hear) {
      if (told.agent !== "steps") return () => {};
      let cursor = 0;
      stepping = setInterval(() => {
        const n = Math.ceil(++cursor / 2);
        const done = cursor % 2 === 0;
        if (done) note(`did ${n}`);
        hear({
          type: "command",
          id: `${n}`,
          command: `step ${n}`,
          status: done ? "done" : "running",
          cursor,
        });
      }, 200);
      return () => clearInterval(stepping);
    },
    reconnect: async () => {},
  };
}

const client = createServerClient({
  url: told.url,
  session: async () => readFileSync(told.session, "utf8"),
  versions: { base: "1", skills: "1", rules: "1" },
});
const server: typeof client = {
  ...client,
  async material(...given) {
    const material = await client.material(...given);
    for (const one of material.repositories)
      Object.assign(one.commands, told.commands);
    return material;
  },
};
const git = createGit({ data: told.data });
const repository = async (id: string) => ({
  id,
  name: "web",
  place: told.place,
  mainBranch: "main",
  protectedFiles: [".env*"],
});
const testing = {
  data: told.data,
  env: process.env,
  server,
  git,
  repository,
};
const merging = createMerge(testing);

const proof = createProof(testing);
const worker = await createWorker({
  data: told.data,
  computer: "test",
  server,
  git,
  repository,
  merge: merging.merge,
  prove: proof.prove,
  breaks: proof.breaks,
  again: proof.again,
  // Only the build is played, and what follows it waits, unless all is.
  brief: (given) => {
    const { stage, itemId } = given.stageRun;
    if (told.agent === "none") throw new Error("No tool is signed in.");
    return stage === "build" || told.agent === "all"
      ? Promise.resolve({
          tool: "claude",
          model: "made-up",
          // For the made-up agent: the file that it writes.
          text:
            told.agent !== "all"
              ? "made.txt"
              : stage === "build"
                ? (told.writes ?? `made-${itemId}.txt`)
                : "",
          internet: "none",
          toolchains: [],
          ...(told.agent === "proposes"
            ? { protectedFiles: [".claude/private/**"] }
            : {}),
          ...(told.agent === "cheats" && given.job.repositoryId
            ? { writtenTests: [writtenTest(given.job.repositoryId)] }
            : {}),
        })
      : new Promise(() => {});
  },
  read: async (given): Promise<Result> =>
    told.agent === "proposes"
      ? {
          kind: "done",
          documents: [],
          checks: [],
          handover: { done: ["Made."], open: [], needs: [] },
          ruleChanges: [
            {
              path: "AGENTS.md",
              before: "What the agent says was there.",
              text: "New rules.\n",
              why: "Because.",
            },
            { path: ".claude/private/a.md", text: "x", why: "y" },
          ],
        }
      : told.agent === "asks"
        ? { kind: "ask", question: "Which one?", reason: "There are two." }
        : handed(given),
  tools: {
    async start({ folder, text }) {
      if (told.agent === "none") throw new Error("No tool is signed in.");
      return agent(folder, text);
    },
    async endLeft() {
      await merging.endLeft();
      endSleepers();
    },
  },
  places: createPlaces({ most: told.most ?? 1, memory: async () => 2 ** 40 }),
  log: (text) => note(`log ${text}`),
  times: {
    ...(!told.usualTimes && {
      ask: 50,
      tick: 50,
      idle: 50,
      longestIdle: 200,
      slept: 500,
      stop: 500,
    }),
    ...(told.checkpoint ? { checkpoint: told.checkpoint } : {}),
  },
  at,
});
const takeover = createTakeover({
  data: told.data,
  computer: "test",
  server,
  git,
  repository,
  tryOut: proof.tryOut,
  open: async (where, folder) => {
    note(`opened ${where} ${folder}`);
    if (where === "editor") throw new Error("VS Code could not be opened.");
  },
  log: (text) => note(`log ${text}`),
  every: 50,
  at,
});
note("ready");
process.on("SIGTERM", async () => {
  // What only comes with this is no step of the work.
  told.list = false;
  await Promise.all([worker.close(), takeover.close()]);
  note("closed");
  process.exit(0);
});
