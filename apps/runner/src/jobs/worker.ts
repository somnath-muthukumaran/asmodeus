// Takes jobs from the server, lets an agent work on each in its closed space,
// saves the work outside of it, and reports. Everything that must not be lost is
// on the disk before the next step begins, so it may be killed at any moment.
import { randomUUID } from "node:crypto";
import { mkdir, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import type {
  AccessWish,
  JobDelivery,
  JobMessage,
  ModelChoice,
  StageDraft,
  Usage,
  WrittenTests,
} from "@asmodeus/contracts";
import type { Confirms } from "../briefing/answer.ts";
import { askBeforeMove, askForHandover, goOn } from "../briefing/build.ts";
import { draftOf } from "../briefing/draft.ts";
import { chatLimit } from "../briefing/limits.ts";
import { notFound } from "../briefing/notfound.ts";
import {
  type Ecosystem,
  judgeLine,
  type Rules,
  refusal,
} from "../policy/rules.ts";
import type {
  Ended,
  Permit,
  Run,
  StartOptions,
  Step,
  ToolKey,
} from "../providers/types.ts";
import { leftBy } from "../runs/handoff/left.ts";
import { cover } from "../sandbox/secrets.ts";
import type { Internet } from "../sandbox/types.ts";
import {
  type Git,
  itemBranch,
  jobBranch,
  NeedsPerson,
  type Source,
} from "./git.ts";
import { type Places, tooMany } from "./places.ts";
import type { Again, Breaks, Prove } from "./proof.ts";
import { notRules, proposals } from "./rules.ts";
import {
  branchPoint,
  comparePlaces,
  type Judge,
  listOf,
  type PlaceList,
} from "./samechange.ts";
import { Away, Refused, type ServerClient } from "./server.ts";
import {
  type BreakReason,
  openState,
  type Report,
  type Result,
  type Working,
} from "./state.ts";
import { createStories, type Entry, recorder } from "./story.ts";

export interface Repository extends Source {
  /** The name of its folder. */
  name: string;
}

/** Where one delivery works. */
export interface Place {
  folder: string;
  home: string;
  /** The other repositories of the app, only to read. */
  readOnly: string[];
  /** The folder of each repository, by its id. */
  folders?: Record<string, string>;
  protectedFiles: string[];
}

export interface Brief {
  tool: ToolKey;
  model: string;
  effort?: StartOptions["effort"];
  coveredByPlan?: boolean;
  text: string;
  internet: Internet;
  /** Folders of the languages that the work needs. */
  toolchains: string[];
  /** Finishes the text once the job has its place. It may ask a reader first. */
  compose?(read: Reader): Promise<{ text: string; readOnly: string[] }>;
  /** More files that are never read or written. */
  protectedFiles?: string[];
  /** Tests that were written before the code. A change of them is put back. */
  writtenTests?: WrittenTests[];
  /** The places that the work is compared with. */
  list?: PlaceList;
  /** Looks at what the agent hands in, while it can still correct it. */
  judge?: Judge;
  /** What a review has to say yes or no to. */
  confirms?: Confirms;
  /** The sections that were finished before the work was stopped. */
  draft?: string;
  /** Nothing may be written, only a plan comes back. */
  writesNothing?: boolean;
  /** More addresses that a person has said yes to. */
  hosts?: string[];
  /** The command rules. Without them the closed space alone holds the agent. */
  rules?: Omit<Rules, "root" | "lenient">;
  /** What a person is shown when the agent needs a yes. */
  describe?(
    wish: AccessWish,
    ecosystem?: Ecosystem,
    why?: string,
  ): Promise<{ question: string; reason: string; access: AccessWish }>;
}

/** Lets an agent that can only read answer about a text. */
export type Reader = (prompt: string) => Promise<string>;

/** What a merge needs from the delivery it is part of. */
export interface Merging {
  /** Set when nobody waits for the merge any more. */
  signal: AbortSignal;
  /**
   * From here on a stop or a pause does not end it, so that what was done to main
   * is reported. False gives this up again.
   */
  seal(on: boolean): void;
  at(step: string): void;
}

/** The job cannot be done now. It is not started. */
export class Waits extends Error {
  /** A card asks a person how it goes on. Other jobs are not held up by it. */
  readonly asked: boolean;
  constructor(reason: string, asked = false) {
    super(reason);
    this.asked = asked;
  }
}

export interface Tools {
  start(
    options: StartOptions,
    reach: Pick<Place, "readOnly" | "protectedFiles"> &
      Pick<Brief, "internet" | "toolchains" | "writesNothing" | "hosts"> & {
        readsOutside?: boolean;
        guard?: {
          rules: Omit<Rules, "root" | "lenient"> & { toolAsks: boolean };
          asked(body: string): void;
        };
      },
  ): Promise<Run>;
  /** Ends what a killed runner left behind. */
  endLeft(): Promise<void>;
}

export interface WorkerOptions {
  /** The data folder of the runner. */
  data: string;
  /** The name of this computer. */
  computer: string;
  server: ServerClient;
  git: Git;
  repository(id: string): Promise<Repository>;
  /** What the agent gets for a job. */
  brief(
    given: JobDelivery,
    place: Place,
    /** True when nobody waits for the brief any more. */
    over: () => boolean,
  ): Promise<Brief>;
  /** Brings a ticket into main, or takes it back. Code does it, no agent. */
  merge(given: JobDelivery, dir: string, merging: Merging): Promise<Result>;
  /** Tests a result on the commit that the ticket gets. */
  prove: Prove;
  /** Says what a build takes away from repositories that call it. */
  breaks: Breaks;
  /** Runs the tests of a commit again, without an agent. */
  again: Again;
  /** Reads the result from an agent that is ready. */
  read(
    given: JobDelivery,
    run: Run,
    place: Place,
    brief: Brief,
  ): Promise<Result>;
  tools: Tools;
  places: Places;
  log?: (text: string) => void;
  /** Hears each step of an agent. Keys and passwords in it are covered. */
  heard?: (given: JobDelivery, step: Step) => void;
  times?: Partial<typeof usualTimes>;
  /** For tests: called between any two steps. */
  at?: (step: string) => void;
}

export const usualTimes = {
  /** How often the server is asked if a job is stopped or paused. */
  ask: 2000,
  tick: 1000,
  idle: 2000,
  longestIdle: 30_000,
  /** How long to take nothing after no tool could do a job. */
  noTool: 60_000,
  /** A gap this long between two ticks means that the computer slept. */
  slept: 15_000,
  /** A failure this soon after a sleep comes from it. */
  wakingUp: 5 * 60_000,
  checkpoint: 5 * 60_000,
  /** The time an agent may work on one delivery, without sleep. */
  longest: 2 * 60 * 60_000,
  /** How long a tool may take to stop by itself. */
  stop: 5000,
  /** How long a person who takes over waits for the current step. */
  step: 2 * 60_000,
  /** How often the new steps of a run are sent. */
  report: 2000,
  /** A time without the server that is longer than this gets a step. */
  gap: 20_000,
  /** How long a report waits for the last steps before it. */
  lastWords: 5000,
};

type Ending =
  | { result: Result }
  | { why: BreakReason; reason: string; handover?: string }
  /** Somebody else has the job now. Nothing is reported. */
  | { gone: string };

interface Live {
  end(ending: Ending): void;
  readonly ended: Promise<Ending>;
  ending?: Ending;
  /** All files are in the folder, so what is missing was deleted by the agent. */
  filled?: boolean;
  /** Working time without sleep. */
  awake: number;
  wokeAt?: number;
  run?: Run;
  /** Set while main is being moved: nothing from outside ends the delivery. */
  sealed?: boolean;
  abort: AbortController;
  /** From people, as far as the server has said. */
  messages: JobMessage[];
  /** How many of them the agent has got, and how many the server knows of. */
  sent: number;
  told: number;
  /** What the agent does now, for people to see. */
  doing?: string;
  /** Finds what can be read of the document that the agent writes. */
  draft?: () => StageDraft | undefined;
  /** Set when a person takes over: the working time until it has to end. */
  yields?: number;
  /** Set at a checkpoint when the agent should get new messages. */
  deliver?: boolean;
  /** What works on it, once that is known. */
  now?: ModelChoice;
  /** The model that a person chose last, as one text. */
  wanted?: string;
  /** Where a person moves it, and the working time until it has to begin. */
  to?: ModelChoice;
  moveBy?: number;
  /** Set when a step is over, so that it can move. */
  moves?: boolean;
  /** Set while a person is asked for. */
  wish?: Promise<void>;
  /** What the chats before this one used. */
  used: Usage[];
  over: Promise<void>;
  /** Writes down what the agent does, for people to read. */
  record?: ReturnType<typeof recorder>;
}

/** One record for each model. */
export function together(all: Usage[]): Usage[] {
  const found = new Map<string, Usage>();
  for (const one of all) {
    const key = `${one.provider} ${one.model}`;
    const before = found.get(key);
    if (!before) {
      found.set(key, one);
      continue;
    }
    const sum = (a?: number, b?: number) =>
      a === undefined && b === undefined ? undefined : (a ?? 0) + (b ?? 0);
    const cacheRead = sum(before.cacheRead, one.cacheRead);
    const cacheWrite = sum(before.cacheWrite, one.cacheWrite);
    // An amount for a part of the work would pass for the whole.
    const usd =
      before.usd === undefined || one.usd === undefined
        ? undefined
        : before.usd + one.usd;
    const { usd: _, ...counts } = one;
    const windows = one.windows ?? before.windows;
    found.set(key, {
      ...counts,
      input: before.input + one.input,
      output: before.output + one.output,
      ...(cacheRead === undefined ? {} : { cacheRead }),
      ...(cacheWrite === undefined ? {} : { cacheWrite }),
      ...(usd === undefined ? {} : { usd }),
      ...(windows ? { windows } : {}),
      howKnown: usd === undefined ? "not_known" : one.howKnown,
    });
  }
  return [...found.values()];
}

/** What a step looks like for a person, if it says anything. */
export function doingOf(
  step: Step,
  /** Left out of what is said: where the work lies on this computer. */
  folders: string[] = [],
): string | undefined {
  const line = (text: string) =>
    cover(folders.reduce((all, one) => all.replaceAll(`${one}/`, ""), text))
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 190);
  if (step.type === "command") return `Runs ${line(step.command)}`;
  if (step.type === "file") return `Changes ${line(step.path)}`;
  if (step.type === "thinking") return "Thinks";
  return step.type === "text" ? "Writes" : undefined;
}
const isOver = (step: Step) =>
  step.type === "command" || step.type === "file"
    ? step.status !== "running"
    : step.type === "text" || step.type === "end";
const nameOf = (one: ModelChoice) => `${one.provider}/${one.model}`;
const moved = {
  why: "moved",
  reason: "It goes on with another model.",
} as const;
const takenOver = {
  why: "taken_over",
  reason: "A person took this over.",
} as const;

/** What stands for the result of an agent when a person did the work. */
export function byPerson({ job, stageRun }: JobDelivery): Result {
  const reason = job.byHand?.reason;
  return {
    kind: "done",
    documents: [
      {
        type: stageRun.stage === "tests" ? "tests" : "handover",
        content: "A person finished this by hand.",
        facts: [],
      },
    ],
    handover: {
      done: ["A person finished this by hand."],
      open: reason
        ? [`A test fails, and the person says why it is finished: ${reason}`]
        : [],
      needs: [],
    },
    checks: [],
  };
}

/** How many chats one delivery may fill. */
const mostChats = 10;
const text = (steps: Step[]) =>
  steps.flatMap((s) => (s.type === "text" ? [s.text] : [])).join("\n");

const reasonOf = (error: unknown) =>
  (error instanceof Error ? error.message : String(error)) || "Unknown.";
const sleep = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));
export const folderName = (name: string) =>
  name.replace(/[^\w.-]+/g, "-").replace(/^\.+/, "") || "repository";

export async function createWorker(options: WorkerOptions) {
  const { git, places, server, tools } = options;
  const times = { ...usualTimes, ...options.times };
  // The server gives out a job that waits at once again.
  let notBefore = 0;
  const log = options.log ?? (() => {});
  const at = options.at ?? (() => {});
  const state = await openState(options.data);
  const change: typeof state.change = async (what) => {
    at("before the disk");
    await state.change(what);
    at("on the disk");
  };
  const live = new Map<string, Live>();
  const stories = createStories({
    data: options.data,
    server,
    git,
    every: times.report,
    gap: times.gap,
    log,
  });
  let closing = false;
  const closed = new AbortController();
  let waiting = 0;
  /** Ends the wait of the loop, also one that is about to begin. */
  let woken = false;
  let rouse = () => {};
  const wake = () => {
    woken = true;
    rouse();
  };

  const sources = new Map<string, Repository>();
  const repository = async (id: string) => {
    const one = sources.get(id) ?? (await options.repository(id));
    sources.set(id, one);
    return one;
  };

  /** Makes the folders of a delivery, from the last commit of the work. */
  const prepare = async (given: JobDelivery, dir: string): Promise<Place> => {
    const { job, stageRun } = given;
    const place: Place = {
      folder: join(dir, "work"),
      home: join(dir, "home"),
      readOnly: [],
      protectedFiles: [],
    };
    await mkdir(place.home, { recursive: true, mode: 0o700 });
    await mkdir(join(dir, "index"), { recursive: true, mode: 0o700 });
    const starts = new Map(
      job.startCommits.map((s) => [s.repositoryId, s.commit]),
    );
    if (job.repositoryId && !starts.has(job.repositoryId))
      starts.set(job.repositoryId, "");
    const names = new Set<string>();
    for (const [id, start] of starts) {
      const source = await repository(id);
      const own = id === job.repositoryId;
      let commit = await git.start(source, [
        ...(own ? [jobBranch(job.id)] : []),
        itemBranch(stageRun.itemId),
        start || undefined,
      ]);
      if (own && job.joins) {
        await git.start(source, [job.joins]);
        commit = await git.withMain(id, commit, job.joins);
      }
      let name = folderName(source.name);
      while (names.has(name.toLowerCase())) name += "-2";
      names.add(name.toLowerCase());
      // The space may write one folder and all below it, so the others are
      // never inside of it.
      const folder = join(dir, own ? "work" : "beside", name);
      await git.checkOut(id, commit, folder, join(dir, "index", id));
      if (own) {
        await git.begin(id, job.id, commit);
        await stories.begin(job.id, job.delivery, id, commit);
      }
      if (own) place.folder = folder;
      else place.readOnly.push(folder);
      place.folders = { ...place.folders, [id]: folder };
      place.protectedFiles.push(...source.protectedFiles);
    }
    await mkdir(place.folder, { recursive: true, mode: 0o700 });
    return place;
  };

  /** Saves the folder of a delivery. Undefined for a job without code. */
  const save = async (given: JobDelivery, dir: string) => {
    const { job, stageRun } = given;
    if (!job.repositoryId) return undefined;
    const source = await repository(job.repositoryId);
    const start = job.startCommits.find((s) => s.repositoryId === source.id);
    const parent = await git.start(source, [
      jobBranch(job.id),
      itemBranch(stageRun.itemId),
      start?.commit,
    ]);
    const working = state.now().working[job.id];
    const written = working?.written?.filter(
      (w) => w.repositoryId === source.id,
    );
    const only = working?.list?.only;
    // They have to be here before they can be put back.
    for (const one of written ?? [])
      await git
        .start(source, [one.start])
        .then(() => git.start(source, [one.commit]));
    const saved = await git.save({
      ...(written ? { written } : {}),
      ...(only ? { only } : {}),
      itemId: stageRun.itemId,
      source,
      jobId: job.id,
      delivery: job.delivery,
      parent,
      folder: join(dir, "work", folderName(source.name)),
      index: join(dir, "index", source.id),
    });
    if (saved.commit !== parent) await keepCheckpoint(given, saved.commit);
    return saved;
  };

  /** Tells what a saved commit changed. It is sent beside the work. */
  const keepCheckpoint = async ({ job }: JobDelivery, commit: string) => {
    const id = job.repositoryId as string;
    let from = job.startCommits.find((s) => s.repositoryId === id)?.commit;
    // Another computer may have named a start that is not here yet.
    if (from) {
      const start = from;
      from = await repository(id)
        .then(async (source) => {
          await git.start(source, [start]);
          return git.leftMain(source, start, commit);
        })
        .catch((error) => {
          log(reasonOf(error));
          return start;
        });
    }
    live.get(job.id)?.record?.speak();
    await stories.saved(job.id, job.delivery, id, commit, from);
  };

  /** The last steps of a delivery, before its reports go. */
  const closeStory = async (given: JobDelivery, ending: Ending) => {
    const { job } = given;
    live.get(job.id)?.record?.finish();
    stories.stop(job.id);
    if ("gone" in ending) return;
    // Saved just before the app broke off, and not noted yet.
    if (job.repositoryId) {
      const tip = await git
        .find(job.repositoryId, jobBranch(job.id))
        .catch(() => undefined);
      if (tip) await keepCheckpoint(given, tip);
    }
    const why =
      "why" in ending
        ? ending.reason
        : ending.result.kind === "blocked"
          ? ending.result.reason
          : ending.result.kind === "ask"
            ? ending.result.question
            : "The work is done.";
    await stories.add(job.id, job.delivery, {
      kind: "end",
      text: cover(why).slice(0, 20_000),
    });
  };

  const sender = ({ job, token }: JobDelivery) => ({
    jobId: job.id,
    delivery: job.delivery,
    token,
  });
  const command = ({ job }: JobDelivery) => ({
    commandId: randomUUID(),
    jobId: job.id,
    delivery: job.delivery,
  });
  const brokeOff = (
    from: Pick<Report, "jobId" | "delivery" | "token">,
    why: BreakReason,
    reason: string,
    usage: Usage[],
    handover?: string,
  ): Report => ({
    jobId: from.jobId,
    delivery: from.delivery,
    token: from.token,
    send: "broke-off",
    body: {
      commandId: randomUUID(),
      jobId: from.jobId,
      delivery: from.delivery,
      why,
      reason,
      usage,
      ...(handover ? { handover: cover(handover).slice(0, 40_000) } : {}),
    },
  });
  const blocked = (
    from: Pick<Report, "jobId" | "delivery" | "token">,
    reason: string,
    tried: string[],
    usage: Usage[],
  ): Report[] => [
    {
      jobId: from.jobId,
      delivery: from.delivery,
      token: from.token,
      send: "blocked",
      body: {
        commandId: randomUUID(),
        jobId: from.jobId,
        delivery: from.delivery,
        reason,
        tried,
      },
    },
    brokeOff(from, "asked", reason, usage),
  ];

  /** The reports that follow from the end of a delivery. */
  const reportsOf = async (
    { given, dir, usage, closed: closedFiles = [], list }: Working,
    ending: Ending,
    filled: boolean,
  ): Promise<Report[]> => {
    const from = sender(given);
    // After a crash the last commit counts, not what lies in the folder.
    const crashed = "why" in ending && ending.why === "crashed";
    // A merge, tests that run again and accepted rules have no folder of an agent.
    const noFolder =
      given.stageRun.stage === "release" ||
      !!given.job.testsOnly ||
      !!given.job.rulesOnly ||
      !!given.job.settledOnly;
    const saved =
      crashed || !filled || noFolder
        ? undefined
        : await save(given, dir).catch((error) => {
            if ("result" in ending) throw error;
            log(`The work could not be saved: ${reasonOf(error)}`);
            return undefined;
          });
    if ("gone" in ending) return [];
    if (saved?.problems.length)
      return blocked(from, saved.problems.join(" "), [], usage);
    if ("why" in ending)
      return [
        brokeOff(from, ending.why, ending.reason, usage, ending.handover),
      ];
    const { result } = ending;
    if (result.kind === "blocked")
      return blocked(from, result.reason, result.tried, usage);
    if (result.kind === "ask")
      return [
        {
          ...from,
          send: "ask",
          body: {
            ...command(given),
            question: result.question,
            ...(result.questions ? { questions: result.questions } : {}),
            reason: result.reason,
            ...(result.access ? { access: result.access } : {}),
          },
        },
        brokeOff(from, "asked", result.question, usage),
      ];
    const { kind: _, ruleChanges, ...made } = result;
    const { stage, itemId } = given.stageRun;
    const rules = saved?.rules ?? [];
    if (rules.length)
      made.handover = {
        ...made.handover,
        open: [
          ...made.handover.open,
          `The agent wanted to change files with rules: ${rules.join(", ")}. This was left out. A person makes such a change.`,
        ],
      };
    const putBack = saved?.restored ?? [];
    if (putBack.length)
      made.handover = {
        ...made.handover,
        open: [
          ...made.handover.open,
          `The agent changed tests that were written before the code: ${putBack.join(", ")}. This was put back.`,
        ],
      };
    if (saved?.outside.length)
      made.handover = {
        ...made.handover,
        open: [
          ...made.handover.open,
          `The agent changed files that are not its own: ${saved.outside.slice(0, 20).join(", ")}. This was put back.`,
        ],
      };
    const { script } = made;
    const measure = script
      ? {
          search: script.search,
          files: [],
          shared: [],
          leftOut: list?.leftOut ?? [],
        }
      : list;
    if (saved && measure && stage === "build" && given.job.repositoryId) {
      const source = await repository(given.job.repositoryId);
      const base = await branchPoint(git, source, saved.commit);
      const found = await comparePlaces(
        git,
        source,
        measure,
        { base, now: saved.commit },
        made.leftOut,
      );
      made.leftOut = found.leftOut;
      made.checks = [...made.checks, ...found.checks];
    }
    let proposed: typeof ruleChanges;
    if (ruleChanges?.length && saved && given.job.repositoryId) {
      const source = await repository(given.job.repositoryId);
      const { kept, left } = await proposals(
        git,
        {
          repositoryId: source.id,
          commit: saved.commit,
          closed: [...source.protectedFiles, ...closedFiles],
        },
        ruleChanges,
      );
      if (kept.length) proposed = kept;
      made.handover = {
        ...made.handover,
        open: [...made.handover.open, ...left],
      };
    }
    // A group is not tested alone. All tests run when the last one is in.
    const proved =
      saved && !list?.only && (stage === "tests" || stage === "build");
    const { newTests } = made;
    return [
      {
        ...from,
        send: "hand-in",
        body: {
          ...made,
          ...command(given),
          ...(proposed ? { ruleChanges: proposed } : {}),
          usage,
        },
        ...(saved && given.job.repositoryId
          ? {
              code: {
                repositoryId: given.job.repositoryId,
                itemId,
                commit: saved.commit,
                ...(proved
                  ? {
                      proof: {
                        stage: stage as "tests" | "build",
                        starts: given.job.startCommits,
                        ...(newTests ? { newTests } : {}),
                        ...(made.noTest ? { noTest: made.noTest } : {}),
                        ...(putBack.length ? { putBack } : {}),
                        ...(given.job.byHand ? { byHand: true } : {}),
                      },
                    }
                  : {}),
              },
            }
          : {}),
        // Tested already. The branch of the ticket still has to move to it.
        ...((given.job.rulesOnly || given.job.settledOnly) &&
        given.job.repositoryId &&
        made.commit
          ? {
              code: {
                repositoryId: given.job.repositoryId,
                itemId,
                commit: made.commit,
              },
            }
          : {}),
      },
    ];
  };

  /** Turns the end of a delivery into reports, in one step on the disk. */
  const settle = async (jobId: string, ending: Ending, filled: boolean) => {
    const working = state.now().working[jobId] as Working;
    const reports = await reportsOf(working, ending, filled).catch((error) => [
      brokeOff(
        sender(working.given),
        "crashed",
        reasonOf(error),
        working.usage,
      ),
    ]);
    await closeStory(working.given, ending).catch((error) =>
      log(reasonOf(error)),
    );
    at("saved");
    await change((s) => {
      delete s.working[jobId];
      s.outbox.push(...reports);
    });
    await rm(working.dir, { recursive: true, force: true });
    at("folder gone");
  };

  const keepUsage = async (jobId: string, one: Live) => {
    const now = one.run?.usage();
    if (!now) return;
    const usage = together([...one.used, now]);
    const before = state.now().working[jobId]?.usage;
    if (JSON.stringify(usage) === JSON.stringify(before)) return;
    await change((s) => {
      const working = s.working[jobId];
      if (working) working.usage = usage;
    });
  };

  /** A person moves the work to another model, as soon as a step is over. */
  const hearMove = (one: Live, wants: ModelChoice) => {
    const name = nameOf(wants);
    if (name !== one.wanted) {
      one.wanted = name;
      delete one.moveBy;
      one.moves = false;
      if (one.now && nameOf(one.now) === name) delete one.to;
      else one.to = wants;
    }
    // Without a brief nobody knows yet what it will work with.
    if (!one.to || !one.now) return;
    // Before the first step there is nothing to wait for.
    if (!one.run) one.end(moved);
    one.moveBy ??= one.awake + times.step;
    if (one.awake > one.moveBy) one.moves = true;
  };

  /** Asks the server again and again if the job still counts. */
  const watch = async (given: JobDelivery, one: Live) => {
    const { job, token } = given;
    let known = "";
    while (!one.ending) {
      try {
        const draft = one.draft?.();
        const written = JSON.stringify(draft);
        const { sent } = one;
        const used = one.run?.usage();
        const usage = together([...one.used, ...(used ? [used] : [])]);
        const kept = await server.renew(job.id, job.delivery, token, sent, {
          ...(one.doing ? { doing: one.doing } : {}),
          ...(usage.length ? { usage } : {}),
          ...(draft && written !== known ? { draft } : {}),
          ...(one.run && one.now ? { worksOn: one.now } : {}),
        });
        if (written) known = written;
        void stories.reached(job.id, job.delivery, true);
        one.told = sent;
        one.messages = kept.job.messages ?? one.messages;
        if (one.sealed) {
        } else if (kept.job.end)
          one.end({ why: "stopped", reason: "The work was stopped." });
        else if (kept.paused)
          one.end({ why: "paused", reason: "The work was paused." });
        else if (kept.job.byHand?.state === "stopping") {
          // Between two steps nothing is cut off, and before the first one there
          // is nothing to wait for.
          if (kept.job.byHand.atOnce || !one.run) one.end(takenOver);
          one.yields ??= one.awake + times.step;
          if (one.awake > one.yields) one.end(takenOver);
        } else if (kept.job.wants) hearMove(one, kept.job.wants);
      } catch (error) {
        if (error instanceof Away)
          void stories.reached(job.id, job.delivery, false);
        if (error instanceof Refused && !one.sealed)
          one.end(
            error.code === "runner_out_of_date"
              ? { why: "paused", reason: error.message }
              : { gone: error.message },
          );
        // Without the server the agent goes on. The job waits for it.
      }
      await Promise.race([one.ended, sleep(times.ask)]);
    }
  };

  let last = Date.now();
  /** Counts the time without sleep, and notices when the computer slept. */
  const tick = () => {
    const gap = Date.now() - last;
    last = Date.now();
    for (const one of live.values()) {
      if (gap > times.slept) one.wokeAt = one.awake;
      else one.awake += gap;
      if (one.awake > times.longest && !one.sealed)
        one.end({
          why: "crashed",
          reason: `The agent took longer than ${Math.round(times.longest / 60_000)} minutes.`,
        });
    }
  };

  const agentEnded = async (
    given: JobDelivery,
    run: Run,
    place: Place,
    brief: Brief,
    one: Live,
    ended: Ended,
  ): Promise<Ending> => {
    const { tool } = brief;
    if (ended.outcome === "done") {
      try {
        const reading = options.read(given, run, place, brief);
        reading.catch(() => {});
        // Asking again takes a turn, and a stop does not wait for it.
        const result = await Promise.race([
          reading,
          one.ended.then(() => undefined),
        ]);
        return result ? { result } : (one.ending as Ending);
      } catch (error) {
        return { why: "crashed", reason: reasonOf(error) };
      }
    }
    const reason = ended.reason ?? "The agent ended without a result.";
    if (tooMany(reason)) {
      places.refused(tool, reason);
      return { why: "too_many_requests", reason };
    }
    // Connections break when a computer sleeps. That is a pause. The agent may
    // be faster to notice than the clock.
    tick();
    if (one.wokeAt !== undefined && one.awake - one.wokeAt < times.wakingUp)
      return { why: "paused", reason: "The computer slept." };
    return { why: "crashed", reason };
  };

  /** Ends the delivery with a card that asks a person for this. */
  const wishFor = (
    brief: Brief,
    one: Live,
    wish: AccessWish,
    ecosystem?: Ecosystem,
    why?: string,
  ) => {
    if (one.wish || one.ending || !brief.describe) return;
    one.wish = brief
      .describe(wish, ecosystem, why)
      .then((asked) => one.end({ result: { kind: "ask", ...asked } }))
      .catch((error) => one.end({ why: "crashed", reason: reasonOf(error) }));
  };

  /** What the runner answers a tool that asks before it acts. */
  const permitting =
    (
      brief: Brief,
      place: Place,
      one: Live,
      rules: NonNullable<Brief["rules"]>,
    ): Permit =>
    async ({ name, input }) => {
      const no = (message: string) => ({ allow: false as const, message });
      if (["Read", "Glob", "Grep"].includes(name)) return { allow: true };
      if (["Edit", "Write", "NotebookEdit"].includes(name))
        return brief.writesNothing
          ? no("Plan only: nothing may be written.")
          : { allow: true };
      if (name !== "Bash" || typeof input.command !== "string")
        return no("This is not allowed here.");
      const found = judgeLine(input.command, { ...rules, root: place.folder });
      if (found.verdict === "run") return { allow: true };
      if (found.verdict === "ask")
        wishFor(
          brief,
          one,
          found.wish,
          found.ecosystem,
          typeof input.description === "string" ? input.description : undefined,
        );
      return no(refusal(found));
    };

  /** What the guard inside a space sent. The agent could have sent it too. */
  const fromGuard = (brief: Brief, one: Live) => (body: string) => {
    try {
      const { wish, ecosystem } = JSON.parse(body);
      const kinds = ["command", "address", "package", "file"];
      if (!kinds.includes(wish?.kind) || typeof wish.what !== "string") return;
      if (!wish.what || wish.what.length > 500) return;
      wishFor(
        brief,
        one,
        { kind: wish.kind, what: wish.what },
        ["npm", "pypi", "go", "cargo"].includes(ecosystem)
          ? ecosystem
          : undefined,
      );
    } catch {}
  };

  /** A run that only reads, for text from outside. */
  const reader =
    (given: JobDelivery, brief: Brief, dir: string, one: Live): Reader =>
    async (prompt) => {
      const at = join(dir, `reader-${randomUUID()}`);
      await mkdir(join(at, "folder"), { recursive: true, mode: 0o700 });
      const run = await tools.start(
        {
          tool: brief.tool,
          model: brief.model,
          size: given.job.size,
          folder: join(at, "folder"),
          home: join(at, "home"),
          text: prompt,
          noTools: true,
          permit: async () => ({ allow: false, message: "Only read." }),
          ...(brief.coveredByPlan ? { coveredByPlan: true } : {}),
        },
        {
          readOnly: [],
          protectedFiles: [],
          internet: "none",
          toolchains: [],
          readsOutside: true,
        },
      );
      try {
        const ended = await Promise.race([run.finished, one.ended]);
        if (!("outcome" in ended) || ended.outcome !== "done")
          throw new Error("The text from outside could not be read.");
        return text(await run.steps());
      } finally {
        const usage = run.usage();
        if (usage) one.used.push(usage);
        await run.close();
      }
    };

  /**
   * The end of a turn, "full" when the chat has no more room, "messages" when a
   * person wrote and a checkpoint is here, or "moves" when it goes to another
   * model.
   */
  const turn = async (
    given: JobDelivery,
    run: Run,
    one: Live,
  ): Promise<Ended | Ending | "full" | "messages" | "moves"> => {
    let done: Ended | undefined;
    const finished = run.finished.then((ended) => {
      done = ended;
    });
    while (!done && !one.ending) {
      const context = run.context?.();
      if (context && context.used >= chatLimit(given.job.size, context.window))
        return "full";
      if (one.moves) return "moves";
      if (one.deliver) return "messages";
      await Promise.race([one.ended, finished, sleep(times.ask)]);
    }
    return one.ending ?? (done as Ended);
  };

  /** A merge has no agent, no tool and no folder of work to save. */
  const merge = async (given: JobDelivery, dir: string, one: Live) => {
    const result = await options.merge(given, dir, {
      signal: one.abort.signal,
      seal: (on) => {
        one.abort.signal.throwIfAborted();
        one.sealed = on;
      },
      at,
    });
    at("merge ready");
    await change((s) => {
      const working = s.working[given.job.id] as Working;
      working.result = result;
    });
    one.end({ result });
  };

  /** Gives the agent what a person wrote, in the same chat. */
  const tell = (run: Run, one: Live) => {
    const news = one.messages.slice(one.sent);
    one.sent = one.messages.length;
    return run.send(
      `A person who may steer this work wrote to you:\n${news.map((m) => `- ${cover(m.text)}`).join("\n")}\nGo on with your work.`,
    );
  };
  const halt = (run: Run) =>
    Promise.race([run.stop().catch(() => {}), sleep(times.stop)]);

  /** Another model of the same tool goes on in the same chat, if it can. */
  const changeModel = async (
    run: Run,
    brief: Brief,
    one: Live,
    to: ModelChoice,
  ) => {
    if (to.provider !== brief.tool || !run.change) return false;
    try {
      const used = await run.change(to.model);
      if (used) one.used.push(used);
    } catch (error) {
      log(`The model could not be changed: ${reasonOf(error)}`);
      return false;
    }
    brief.model = to.model;
    one.now = to;
    delete one.to;
    delete one.moveBy;
    one.moves = false;
    return true;
  };

  /** The agent that ends writes down what the next one has to know. */
  const handOver = async (
    run: Run,
    one: Live,
    earlier: Step[],
    folder: string,
  ) => {
    const before = await run.steps();
    let handover = leftBy([...earlier, ...before], folder);
    try {
      await run.send(askBeforeMove);
      const written = await Promise.race([
        run.finished,
        one.ended,
        sleep(times.step).then(() => undefined),
      ]);
      if (!written) await halt(run);
      else if ("outcome" in written && written.outcome === "done")
        handover =
          text((await run.steps()).slice(before.length)).trim() || handover;
    } catch (error) {
      log(reasonOf(error));
    }
    one.end({ ...moved, ...(handover ? { handover } : {}) });
  };

  /**
   * Puts the texts that a person accepted on top of the commit of the ticket,
   * outside the closed space. No agent writes them.
   */
  const putRules = async (
    { job, token }: JobDelivery,
    repositoryId: string,
    start: string,
    dir: string,
  ) => {
    const material = await server.material(job.id, token, { tools: [] });
    const texts = material.ruleChanges ?? [];
    if (!texts.length) throw new Error("There is no text to put in.");
    const source = await repository(repositoryId);
    await git.start(source, [start]);
    const closed = [
      ...source.protectedFiles,
      ...material.toolRules.protectedFiles,
    ];
    for (const { path } of texts)
      if (
        notRules(path, closed) ||
        !(await git.slot(repositoryId, start, path))
      )
        throw new NeedsPerson(
          `The accepted text of “${path}” cannot be put in there.`,
        );
    await mkdir(dir, { recursive: true, mode: 0o700 });
    const commit = await git.putTexts(
      repositoryId,
      start,
      texts,
      join(dir, "rules.index"),
      `Put accepted rules in\n\nJob: ${job.id}\n`,
    );
    await git.move(repositoryId, jobBranch(job.id), commit);
    return {
      commit,
      done: `Put the accepted text of ${texts.map((one) => one.path).join(", ")} in.`,
    };
  };

  /**
   * Puts the files that a person settled on top of the ticket and main together,
   * outside the closed space. No branch moves for a check.
   */
  const putSettled = async (
    given: JobDelivery,
    repositoryId: string,
    start: string,
    dir: string,
  ) => {
    const { job, token } = given;
    const { settle } = await server.material(job.id, token, { tools: [] });
    const files = settle?.files ?? [];
    const main = job.joins;
    if (!files.length || !main) throw new Error("There is nothing to settle.");
    const source = await repository(repositoryId);
    await git.start(source, [start]);
    await git.start(source, [main]);
    const joined = await git.withMain(repositoryId, start, main);
    for (const { path } of files)
      if (!(await git.slot(repositoryId, joined, path)))
        throw new NeedsPerson(`The text of “${path}” cannot be put in there.`);
    await mkdir(dir, { recursive: true, mode: 0o700 });
    const commit = await git.putTexts(
      repositoryId,
      joined,
      files,
      join(dir, "settled.index"),
      "Settle a conflict by hand\n",
    );
    const left = await git.marked(repositoryId, main, commit);
    if (left.length)
      throw new NeedsPerson(
        `Conflict marks are still in the file: ${left.join(", ")}.`,
      );
    if (given.stageRun.stage !== "release") {
      await stories.begin(job.id, job.delivery, repositoryId, joined);
      await git.move(repositoryId, jobBranch(job.id), commit);
    }
    return {
      commit,
      done: `Put in what a person settled by hand: ${files.map((one) => one.path).join(", ")}.`,
    };
  };

  /** What code sees when all groups of a change in many places are in. */
  const lookAtAll = async (
    given: JobDelivery,
    repositoryId: string,
    commit: string,
    dir: string,
    one: Live,
  ) => {
    const { job, stageRun, token } = given;
    if (!job.testsOnly || stageRun.stage !== "build") return { open: [] };
    const material = await server.material(job.id, token, { tools: [] });
    const list = listOf(material, repositoryId);
    if (!list) return { open: [] };
    const source = await repository(repositoryId);
    const base = await branchPoint(git, source, commit);
    const found = await comparePlaces(git, source, list, { base, now: commit });
    const open = await options.breaks(
      sender(given),
      {
        repositoryId,
        commit,
        starts: job.startCommits.map((s) =>
          s.repositoryId === repositoryId ? { ...s, commit: base } : s,
        ),
      },
      join(dir, "breaks"),
      one.abort.signal,
    );
    const risks: NonNullable<Extract<Result, { kind: "done" }>["risks"]> =
      open.length ? ["breaks_agreement"] : [];
    return { ...found, open, ...(risks.length ? { risks } : {}) };
  };

  /**
   * Runs the tests of a ticket again, after accepted rules or a conflict settled
   * by hand when the job is for those. No agent, no tool and no model.
   */
  const testAgain = async (given: JobDelivery, dir: string, one: Live) => {
    const { job } = given;
    const { repositoryId } = job;
    const start = job.startCommits.find(
      (s) => s.repositoryId === repositoryId,
    )?.commit;
    if (!repositoryId || !start) throw new Error("There is nothing to test.");
    const { commit, done } = job.settledOnly
      ? await putSettled(given, repositoryId, start, dir)
      : job.rulesOnly
        ? await putRules(given, repositoryId, start, dir)
        : { commit: start, done: "The tests were run again on the same code." };
    // A check of what a person wrote. Nothing is saved yet.
    const onlyLooks = given.stageRun.stage === "release";
    const run = await options.again(
      sender(given),
      { repositoryId, commit, starts: job.startCommits },
      join(dir, "tests"),
      one.abort.signal,
    );
    const { open, ...whole } = await lookAtAll(
      given,
      repositoryId,
      commit,
      dir,
      one,
    );
    one.abort.signal.throwIfAborted();
    at("tests ran");
    const result: Result = {
      kind: "done",
      ...(onlyLooks ? {} : { commit }),
      testRuns: [run],
      checks: [],
      documents: [],
      ...whole,
      handover: {
        done: [done],
        open,
        needs: [],
      },
    };
    await change((s) => {
      (s.working[job.id] as Working).result = result;
    });
    one.end({ result });
  };

  const work = async (given: JobDelivery, dir: string, one: Live) => {
    const { job } = given;
    // Decided by the job alone, so that nothing can start an agent for it.
    if (job.testsOnly || job.rulesOnly || job.settledOnly)
      return testAgain(given, dir, one);
    if (given.stageRun.stage === "release") return merge(given, dir, one);
    const place = await prepare(given, dir);
    one.filled = true;
    at("folders made");
    if (one.ending) return;
    if (job.byHand?.state === "finished") {
      const result = byPerson(given);
      await change((s) => {
        (s.working[job.id] as Working).result = result;
      });
      return one.end({ result });
    }
    const asked = options.brief(given, place, () => !!one.ending);
    asked.catch(() => {});
    const brief = await Promise.race([asked, one.ended.then(() => undefined)]);
    if (!brief) return;
    one.now = { provider: brief.tool, model: brief.model };
    // It may have been moved while this was asked for.
    if (one.to && nameOf(one.to) === nameOf(one.now)) delete one.to;
    place.protectedFiles.push(...(brief.protectedFiles ?? []));
    // On the disk before the agent starts, so that a kill changes nothing.
    const written = brief.writtenTests;
    const closedFiles = brief.protectedFiles;
    if (
      given.stageRun.stage === "build" &&
      (written?.length || closedFiles?.length || brief.list)
    )
      await change((s) => {
        const working = s.working[job.id] as Working;
        if (brief.list) working.list = brief.list;
        if (written?.length) working.written = written;
        if (closedFiles?.length) working.closed = closedFiles;
      });
    waiting++;
    try {
      while (!one.ending && !places.enter(job.id, brief.tool)) {
        // Another copy found out. The server chooses anew what works on it.
        if (places.usedUntil(brief.tool))
          one.end({
            why: "too_many_requests",
            reason: "The plan of this tool is used up.",
          });
        await Promise.race([one.ended, sleep(times.tick)]);
      }
    } finally {
      waiting--;
    }
    if (one.ending) return;
    let first = brief.text;
    if (brief.compose) {
      const composing = brief.compose(reader(given, brief, dir, one));
      composing.catch(() => {});
      const made = await Promise.race([
        composing,
        one.ended.then(() => undefined),
      ]);
      if (!made) return;
      first = made.text;
      place.readOnly.push(...made.readOnly);
    }

    const { rules } = brief;
    const reach = {
      readOnly: place.readOnly,
      protectedFiles: place.protectedFiles,
      internet: brief.internet,
      toolchains: brief.toolchains,
      ...(brief.writesNothing ? { writesNothing: true } : {}),
      ...(brief.hosts?.length ? { hosts: brief.hosts } : {}),
      ...(rules
        ? {
            guard: {
              rules: { ...rules, toolAsks: brief.tool === "claude" },
              asked: fromGuard(brief, one),
            },
          }
        : {}),
    };
    const checkpoints = async () => {
      let next = times.checkpoint;
      while (!one.ending) {
        await Promise.race([one.ended, sleep(times.ask)]);
        await keepUsage(job.id, one);
        if (one.ending || one.awake < next) continue;
        next = one.awake + times.checkpoint;
        await save(given, dir).catch((error) =>
          log(`The work could not be saved yet: ${reasonOf(error)}`),
        );
        if (one.messages.length > one.sent) one.deliver = true;
      }
    };
    const record = recorder(
      (entry: Entry) => void stories.add(job.id, job.delivery, entry),
      place.folder,
      dirname(place.home),
    );
    one.record = record;
    let saving: Promise<void> | undefined;
    const steps: Step[] = [];
    let handover: string | undefined;
    for (let chat = 1; !one.ending; chat++) {
      const home = chat === 1 ? place.home : `${place.home}-${chat}`;
      const run = await tools.start(
        {
          tool: brief.tool,
          model: brief.model,
          size: job.size,
          folder: place.folder,
          home,
          text: handover === undefined ? first : goOn(first, handover),
          ...(brief.effort ? { effort: brief.effort } : {}),
          ...(brief.coveredByPlan ? { coveredByPlan: true } : {}),
          ...(rules && brief.tool === "claude"
            ? { permit: permitting(brief, place, one, rules) }
            : {}),
        },
        reach,
      );
      record.chat();
      run.onStep((step) => {
        options.heard?.(given, step);
        try {
          record.hear(step);
        } catch (error) {
          log(reasonOf(error));
        }
        one.doing =
          doingOf(step, [place.folder, dirname(place.home)]) ?? one.doing ?? "";
        if (one.yields !== undefined && isOver(step)) one.end(takenOver);
        if (one.to && isOver(step)) one.moves = true;
      });
      one.run = run;
      if (["discovery", "prd"].includes(given.stageRun.stage) && !job.copy)
        one.draft = () => draftOf(run.saying?.() ?? "", brief.draft);
      // On the disk at once: a tool that was started has cost something.
      await keepUsage(job.id, one);
      if (chat === 1) {
        // The briefing holds what was written before.
        one.sent = job.messages?.length ?? 0;
        one.awake = 0;
        at("agent started");
        saving = checkpoints().catch((error) => log(reasonOf(error)));
      }
      let ended = await turn(given, run, one);
      // What a person wrote is read at a checkpoint, or when the turn ends,
      // and then before the result is.
      while (ended !== "full") {
        const atEnd = typeof ended === "object" && "outcome" in ended;
        if (atEnd) {
          await one.wish;
          if ((ended as Ended).outcome !== "done") break;
        }
        if (ended === "moves" && one.to) {
          await halt(run);
          if (one.ending) break;
          if (!(await changeModel(run, brief, one, one.to))) {
            await handOver(run, one, steps, place.folder);
            break;
          }
          await run.send("Go on with your work.");
          ended = await turn(given, run, one);
          continue;
        }
        if (one.ending || (atEnd && one.messages.length === one.sent)) break;
        if (ended === "messages") await halt(run);
        else if (!atEnd) break;
        if (one.ending) break;
        one.deliver = false;
        await tell(run, one);
        ended = await turn(given, run, one);
      }
      if (ended !== "full") {
        steps.push(...(await run.steps()));
        if (typeof ended === "object" && "outcome" in ended) {
          // A wish counts before the end of the turn that raised it.
          await one.wish;
          if (!one.ending) {
            const ending = await agentEnded(
              given,
              run,
              { ...place, home },
              brief,
              one,
              ended,
            );
            if ("why" in ending && ending.why === "too_many_requests")
              ending.handover = leftBy(steps, place.folder);
            one.end(ending);
          }
        } else await halt(run);
        break;
      }
      // The chat is full. The work is saved, and a new one goes on.
      await halt(run);
      await save(given, dir).catch((error) =>
        log(`The work could not be saved yet: ${reasonOf(error)}`),
      );
      if (chat >= mostChats) {
        one.end({
          why: "crashed",
          reason: "The chat of the agent was full again and again.",
        });
        break;
      }
      const before = await run.steps();
      steps.push(...before);
      await run.send(askForHandover);
      const written = await Promise.race([run.finished, one.ended]);
      if (!("outcome" in written)) break;
      if (written.outcome !== "done") {
        one.end(await agentEnded(given, run, place, brief, one, written));
        break;
      }
      handover = text((await run.steps()).slice(before.length));
      const usage = run.usage();
      if (usage) one.used.push(usage);
      await run.close();
      delete one.run;
    }
    await saving;
    at("agent ready");
    // The result first: the agent is paid, and may still have programs running.
    const ending = await one.ended;
    if ("result" in ending && ending.result.kind === "done" && brief.rules) {
      const found = notFound(
        steps,
        ending.result.handover,
        ending.result.notFound,
      );
      if (found.length) ending.result.notFound = found;
    }
    // It may go on with another tool, which sees nothing of this chat.
    if ("why" in ending && ending.why === "paused" && steps.length)
      ending.handover ??= leftBy(steps, place.folder);
    const usage = one.run?.usage();
    await change((s) => {
      const working = s.working[job.id] as Working;
      const all = together([...one.used, ...(usage ? [usage] : [])]);
      if (all.length) working.usage = all;
      if ("result" in ending) working.result = ending.result;
    });
  };

  const carryOut = (given: JobDelivery): Live => {
    const { job } = given;
    const dir = join(options.data, "work", `${job.id}-${job.delivery}`);
    let resolve: (ending: Ending) => void;
    const ended = new Promise<Ending>((done) => {
      resolve = done;
    });
    const one: Live = {
      ended,
      abort: new AbortController(),
      awake: 0,
      used: [],
      messages: job.messages ?? [],
      ...(job.wants ? { wanted: nameOf(job.wants) } : {}),
      sent: 0,
      told: 0,
      end(ending) {
        if (one.ending) return;
        one.ending = ending;
        if (!("result" in ending)) one.abort.abort();
        resolve(ending);
      },
      over: Promise.resolve(),
    };
    live.set(job.id, one);
    one.over = (async () => {
      await stories.start(sender(given));
      const watching = watch(given, one);
      try {
        await work(given, dir, one);
      } catch (error) {
        const asked = error instanceof Waits && error.asked;
        if (error instanceof Waits && !asked)
          notBefore = Date.now() + times.noTool;
        one.end(
          error instanceof NeedsPerson
            ? { result: { kind: "blocked", reason: error.message, tried: [] } }
            : {
                // No tool can do it now: not a crash, and nothing to ask.
                why: asked
                  ? "asked"
                  : error instanceof Waits
                    ? "paused"
                    : "crashed",
                reason: cover(reasonOf(error)),
              },
        );
      }
      await one.run?.close().catch((error) => log(reasonOf(error)));
      at("agent closed");
      await watching;
      if (one.sent > one.told)
        await server
          .renew(job.id, job.delivery, given.token, one.sent)
          .catch((error) => log(reasonOf(error)));
      await settle(job.id, await one.ended, one.filled ?? false);
    })()
      .catch((error) => log(`A job could not be ended: ${reasonOf(error)}`))
      .finally(() => {
        places.leave(job.id);
        live.delete(job.id);
        wake();
      });
    return one;
  };

  /** What follows for the outbox when the server refuses its first report. */
  const refused = (
    report: Report,
    next: Report | undefined,
    error: Refused,
  ) => {
    const over = error.code === "old_delivery" || error.code === "not_found";
    if (over || report.send === "broke-off") return [];
    // The branch of the job keeps the work. What it used still counts.
    if (report.send === "hand-in")
      return [
        brokeOff(
          report,
          error.code === "wrong_step" ? "stopped" : "crashed",
          error.message,
          report.body.usage,
        ),
      ];
    // Without a card, the job would come back again and again.
    if (next?.send === "broke-off")
      next.body.why = error.code === "wrong_step" ? "stopped" : "crashed";
    return [];
  };

  type HandIn = Extract<Report, { send: "hand-in" }>;
  const isSame = (a: Report) => (b: Report) =>
    a.jobId === b.jobId && a.delivery === b.delivery && a.send === b.send;
  /** Puts reports in the place of one, wherever it is in the outbox now. */
  const swap = (report: Report, reports: Report[]) =>
    change((s) => {
      const place = s.outbox.findIndex(isSame(report));
      if (place >= 0) s.outbox.splice(place, 1, ...reports);
    });

  /** The proofs that run beside the loop, each with what ends it. */
  const proving = new Map<string, Promise<void>>();

  /**
   * Renews the job while its result is tested. Returns a signal for when the
   * server would not take it any more.
   */
  const keeping = ({ jobId, delivery, token }: Report) => {
    const abort = new AbortController();
    let why: BreakReason | "gone" | undefined;
    let timer: NodeJS.Timeout | undefined;
    let over = false;
    const end = (reason: BreakReason | "gone") => {
      why = reason;
      abort.abort();
    };
    const renew = async () => {
      try {
        const kept = await server.renew(jobId, delivery, token);
        if (kept.job.end) end("stopped");
        else if (kept.paused) end("paused");
        // The work of the agent is saved already.
        else if (kept.job.byHand?.state === "stopping") end("taken_over");
      } catch (error) {
        if (
          error instanceof Refused &&
          (error.code === "old_delivery" || error.code === "not_found")
        )
          end("gone");
        // Without the server the tests go on.
      }
      if (!over && !why) timer = setTimeout(renew, times.ask);
    };
    void renew();
    return {
      signal: AbortSignal.any([closed.signal, abort.signal]),
      why: () => why,
      stop() {
        over = true;
        clearTimeout(timer);
      },
    };
  };

  /** What follows for a hand in whose tests did not get to an end. */
  const unproven = (
    report: HandIn,
    why: BreakReason | "gone" | undefined,
    error: unknown,
  ): Report[] | undefined => {
    const { usage } = report.body;
    if (why === "gone") return [];
    if (why)
      return [
        brokeOff(
          report,
          why,
          why === "taken_over"
            ? takenOver.reason
            : why === "paused"
              ? "The work was paused."
              : "The work was stopped.",
          usage,
        ),
      ];
    // Tried again later.
    if (error instanceof Away) return undefined;
    if (error instanceof Refused)
      return error.code === "runner_out_of_date"
        ? undefined
        : refused(report, undefined, error);
    return error instanceof NeedsPerson
      ? blocked(report, error.message, [], usage)
      : [brokeOff(report, "crashed", cover(reasonOf(error)), usage)];
  };

  /**
   * Joins the work with what the ticket has, and tests it there. Until then the
   * report stays as it is, so after a kill all of it is done again.
   */
  const proveAndJoin = async (
    report: HandIn,
    code: NonNullable<HandIn["code"]>,
  ) => {
    const { jobId, delivery } = report;
    const dir = join(options.data, "work", `proof-${jobId}-${delivery}`);
    const kept = keeping(report);
    try {
      const commit = await git.join(
        code.repositoryId,
        code.itemId,
        code.commit,
        jobId,
      );
      at("joined");
      const testRuns =
        code.proof &&
        (await options.prove(
          report,
          { ...code.proof, repositoryId: code.repositoryId, commit },
          dir,
          kept.signal,
        ));
      const broken =
        code.proof?.stage === "build"
          ? await options.breaks(
              report,
              { ...code.proof, repositoryId: code.repositoryId, commit },
              dir,
              kept.signal,
            )
          : [];
      const left =
        code.proof?.stage === "build"
          ? await git.marked(
              code.repositoryId,
              await git.main(await repository(code.repositoryId)),
              commit,
            )
          : [];
      kept.signal.throwIfAborted();
      const body = { ...report.body };
      if (left.length) {
        const check = "Merge with main";
        body.checks = [
          ...body.checks,
          {
            check,
            outcome: "failed",
            failure: {
              check,
              expected: "No file has conflict marks.",
              happened: `Conflict marks are still in ${left.join(", ")}.`,
              log: "",
              tried: [],
            },
          },
        ];
      }
      const risk = "breaks_agreement" as const;
      await swap(report, [
        {
          ...report,
          body: {
            ...body,
            // Rules may have been added to the base of a new product.
            commit: testRuns?.[0]?.commit ?? commit,
            ...(testRuns ? { testRuns } : {}),
            ...(broken.length
              ? {
                  risks: [...new Set([...(body.risks ?? []), risk])],
                  handover: {
                    ...body.handover,
                    open: [...body.handover.open, ...broken],
                  },
                }
              : {}),
          },
        },
      ]);
      at("proved");
      wake();
    } catch (error) {
      if (closed.signal.aborted) return;
      const reports = unproven(report, kept.why(), error);
      if (!reports) return log(reasonOf(error));
      await swap(report, reports);
      wake();
    } finally {
      kept.stop();
      await rm(dir, { recursive: true, force: true });
    }
  };

  const startProof = (report: HandIn, code: NonNullable<HandIn["code"]>) => {
    const key = `${report.jobId}/${report.delivery}`;
    if (closing || proving.has(key)) return;
    const done = proveAndJoin(report, code)
      .catch((error) => log(`A result could not be tested: ${reasonOf(error)}`))
      .finally(() => proving.delete(key));
    proving.set(key, done);
  };

  /**
   * The first report that may be sent. Reports of one job, and of one ticket in
   * one repository, keep their order. The tests of those that need them start.
   */
  const next = () => {
    const behind = new Set<string>();
    for (const report of state.now().outbox) {
      const code = report.send === "hand-in" ? report.code : undefined;
      const keys = [
        report.jobId,
        ...(code ? [`${code.itemId}/${code.repositoryId}`] : []),
      ];
      if (!keys.some((key) => behind.has(key))) {
        if (report.send !== "hand-in" || !code || report.body.commit)
          return report;
        startProof(report, code);
      }
      for (const key of keys) behind.add(key);
    }
    return undefined;
  };

  /** Sends the reports that are ready. False when the server is away. */
  const flush = async (): Promise<boolean> => {
    for (;;) {
      const report = next();
      if (!report) return true;
      const code = report.send === "hand-in" ? report.code : undefined;
      // The server takes no steps after the end of a job.
      await stories.send(report, times.lastWords);
      try {
        const answer = await server.report(report);
        at("server answered");
        if (code && report.send === "hand-in" && !answer.outOfDate) {
          await git.accept(
            code.repositoryId,
            code.itemId,
            report.body.commit as string,
          );
          at("ticket moved");
        }
        await swap(report, []);
        if (
          report.send === "hand-in" ||
          (report.send === "broke-off" && report.body.why === "stopped")
        )
          await stories.remove(report.jobId);
      } catch (error) {
        if (!(error instanceof Refused)) {
          log(reasonOf(error));
          return false;
        }
        log(`The server did not take a report: ${error.message}`);
        // An update of the app is needed. The work waits for it.
        if (error.code === "runner_out_of_date") return false;
        await change((s) => {
          const place = s.outbox.findIndex(isSame(report));
          const first = s.outbox[place];
          if (!first) return;
          const after = s.outbox
            .slice(place + 1)
            .find((one) => one.jobId === first.jobId);
          s.outbox.splice(place, 1, ...refused(first, after, error));
        });
        if (error.code === "not_found") await stories.remove(report.jobId);
      }
    }
  };

  /** Ends what is left of the runner before, and reports it. */
  const recover = async () => {
    await tools.endLeft();
    for (const [jobId, working] of Object.entries(state.now().working)) {
      const { job } = working.given;
      if (job.repositoryId) {
        const lock = `${join(working.dir, "index", job.repositoryId)}.lock`;
        await rm(lock, { force: true });
      }
      await settle(
        jobId,
        working.result
          ? { result: working.result }
          : { why: "crashed", reason: "The app on this computer broke off." },
        true,
      );
    }
    await rm(join(options.data, "work"), { recursive: true, force: true });
  };

  /** Asks for the next job. True when there was one. */
  const take = async () => {
    if (waiting > 0 || Date.now() < notBefore) return false;
    // A proof runs programs too, so it counts as a copy.
    if (!(await places.free(live.size + proving.size))) return false;
    const { working, outbox } = state.now();
    const mine = [...Object.keys(working), ...outbox.map((r) => r.jobId)];
    const given = await server.take(options.computer, [...new Set(mine)]);
    if (!given) return false;
    at("job taken");
    const { id, delivery } = given.job;
    const dir = join(options.data, "work", `${id}-${delivery}`);
    await change((s) => {
      s.working[id] = { given, dir, usage: [] };
    });
    carryOut(given);
    return true;
  };

  await recover();

  const ticking = setInterval(tick, times.tick);

  const loop = (async () => {
    let idle = times.idle;
    while (!closing) {
      let more = false;
      woken = false;
      try {
        if (await flush()) {
          more = !closing && (await take());
          idle = times.idle;
        } else idle = Math.min(idle * 2, times.longestIdle);
      } catch (error) {
        if (!(error instanceof Away || error instanceof Refused)) throw error;
        log(error.message);
        idle = Math.min(idle * 2, times.longestIdle);
      }
      if (more || closing || woken) continue;
      await new Promise<void>((done) => {
        const timer = setTimeout(done, idle);
        rouse = () => {
          clearTimeout(timer);
          done();
        };
      });
    }
  })();

  loop.catch((error) => log(`No more jobs are taken: ${reasonOf(error)}`));

  return {
    /** Rejects when the runner cannot go on, for example with a full disk. */
    stopped: loop,
    /** The jobs that are being worked on now. */
    working: () => [...live.keys()],
    /** Pauses all work, saves it and reports it, if the server is there. */
    async close() {
      if (closing) return;
      closing = true;
      closed.abort();
      wake();
      await loop.catch(() => {});
      for (const one of live.values())
        if (!one.sealed)
          one.end({ why: "paused", reason: "The app was closed." });
      await Promise.all([...live.values()].map((one) => one.over));
      await Promise.all(proving.values());
      clearInterval(ticking);
      await flush().catch(() => false);
      await stories.close();
    },
  };
}

export type Worker = Awaited<ReturnType<typeof createWorker>>;
