// Takes jobs from the server, lets an agent work on each in its closed space,
// saves the work outside of it, and reports. Everything that must not be lost is
// on the disk before the next step begins, so it may be killed at any moment.
import { randomUUID } from "node:crypto";
import { mkdir, rm } from "node:fs/promises";
import { join } from "node:path";
import type {
  AccessWish,
  CheckResult,
  JobDelivery,
  Usage,
} from "@asmodeus/contracts";
import { askForHandover, goOn } from "../briefing/build.ts";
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
import { Away, Refused, type ServerClient } from "./server.ts";
import {
  type BreakReason,
  openState,
  type Report,
  type Result,
  type Working,
} from "./state.ts";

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
export class Waits extends Error {}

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
  /** Tests the work of a ticket after its copies were joined. */
  joined(
    from: { jobId: string; token: string },
    repositoryId: string,
    commit: string,
    dir: string,
    signal: AbortSignal,
  ): Promise<CheckResult | undefined>;
  /** Reads the result from an agent that is ready. */
  read(given: JobDelivery, run: Run, place: Place): Promise<Result>;
  tools: Tools;
  places: Places;
  log?: (text: string) => void;
  times?: Partial<typeof usualTimes>;
  /** For tests: called between any two steps. */
  at?: (step: string) => void;
}

export const usualTimes = {
  /** How often the server is asked if a job is stopped or paused. */
  ask: 3000,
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
  stop: 10_000,
};

type Ending =
  | { result: Result }
  | { why: BreakReason; reason: string }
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
  /** Set while a person is asked for. */
  wish?: Promise<void>;
  /** What the chats before this one used. */
  used: Usage[];
  over: Promise<void>;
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
    found.set(key, {
      ...counts,
      input: before.input + one.input,
      output: before.output + one.output,
      ...(cacheRead === undefined ? {} : { cacheRead }),
      ...(cacheWrite === undefined ? {} : { cacheWrite }),
      ...(usd === undefined ? {} : { usd }),
      howKnown: usd === undefined ? "not_known" : one.howKnown,
    });
  }
  return [...found.values()];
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
  let closing = false;
  const closed = new AbortController();
  let waiting = 0;
  let wake = () => {};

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
      const commit = await git.start(source, [
        ...(own ? [jobBranch(job.id)] : []),
        itemBranch(stageRun.itemId),
        start || undefined,
      ]);
      let name = folderName(source.name);
      while (names.has(name.toLowerCase())) name += "-2";
      names.add(name.toLowerCase());
      // The space may write one folder and all below it, so the others are
      // never inside of it.
      const folder = join(dir, own ? "work" : "beside", name);
      await git.checkOut(id, commit, folder, join(dir, "index", id));
      if (own) await git.begin(id, job.id, commit);
      if (own) place.folder = folder;
      else place.readOnly.push(folder);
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
    return git.save({
      source,
      jobId: job.id,
      delivery: job.delivery,
      parent,
      folder: join(dir, "work", folderName(source.name)),
      index: join(dir, "index", source.id),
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
    { given, dir, usage }: Working,
    ending: Ending,
    filled: boolean,
  ): Promise<Report[]> => {
    const from = sender(given);
    // After a crash the last commit counts, not what lies in the folder.
    const crashed = "why" in ending && ending.why === "crashed";
    // A merge has no folder of an agent.
    const merges = given.stageRun.stage === "release";
    const saved =
      crashed || !filled || merges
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
      return [brokeOff(from, ending.why, ending.reason, usage)];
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
            reason: result.reason,
            ...(result.access ? { access: result.access } : {}),
          },
        },
        brokeOff(from, "asked", result.question, usage),
      ];
    const { kind: _, ...made } = result;
    return [
      {
        ...from,
        send: "hand-in",
        body: { ...made, ...command(given), usage },
        ...(saved && given.job.repositoryId
          ? {
              code: {
                repositoryId: given.job.repositoryId,
                itemId: given.stageRun.itemId,
                commit: saved.commit,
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

  /** Asks the server again and again if the job still counts. */
  const watch = async (given: JobDelivery, one: Live) => {
    const { job, token } = given;
    while (!one.ending) {
      try {
        const kept = await server.renew(job.id, job.delivery, token);
        if (one.sealed) {
        } else if (kept.job.end)
          one.end({ why: "stopped", reason: "The work was stopped." });
        else if (kept.paused)
          one.end({ why: "paused", reason: "The work was paused." });
      } catch (error) {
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
    tool: ToolKey,
    one: Live,
    ended: Ended,
  ): Promise<Ending> => {
    if (ended.outcome === "done") {
      try {
        return { result: await options.read(given, run, place) };
      } catch (error) {
        return { why: "crashed", reason: reasonOf(error) };
      }
    }
    const reason = ended.reason ?? "The agent ended without a result.";
    if (tooMany(reason)) {
      places.refused(tool);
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

  /** The end of a turn, or "full" when the chat has no more room. */
  const turn = async (
    given: JobDelivery,
    run: Run,
    one: Live,
  ): Promise<Ended | Ending | "full"> => {
    let done: Ended | undefined;
    const finished = run.finished.then((ended) => {
      done = ended;
    });
    while (!done && !one.ending) {
      const context = run.context?.();
      if (context && context.used >= chatLimit(given.job.size, context.window))
        return "full";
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

  const work = async (given: JobDelivery, dir: string, one: Live) => {
    const { job } = given;
    if (given.stageRun.stage === "release") return merge(given, dir, one);
    const place = await prepare(given, dir);
    one.filled = true;
    at("folders made");
    if (one.ending) return;
    const asked = options.brief(given, place, () => !!one.ending);
    asked.catch(() => {});
    const brief = await Promise.race([asked, one.ended.then(() => undefined)]);
    if (!brief) return;
    place.protectedFiles.push(...(brief.protectedFiles ?? []));
    waiting++;
    try {
      while (!one.ending && !places.enter(job.id, brief.tool))
        await Promise.race([one.ended, sleep(times.tick)]);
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
      }
    };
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
      one.run = run;
      // On the disk at once: a tool that was started has cost something.
      await keepUsage(job.id, one);
      if (chat === 1) {
        one.awake = 0;
        at("agent started");
        saving = checkpoints().catch((error) => log(reasonOf(error)));
      }
      const ended = await turn(given, run, one);
      if (ended !== "full") {
        steps.push(...(await run.steps()));
        if ("outcome" in ended) {
          // A wish counts before the end of the turn that raised it.
          await one.wish;
          if (!one.ending)
            one.end(
              await agentEnded(
                given,
                run,
                { ...place, home },
                brief.tool,
                one,
                ended,
              ),
            );
        } else
          await Promise.race([run.stop().catch(() => {}), sleep(times.stop)]);
        break;
      }
      // The chat is full. The work is saved, and a new one goes on.
      await Promise.race([run.stop().catch(() => {}), sleep(times.stop)]);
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
        one.end(await agentEnded(given, run, place, brief.tool, one, written));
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
      const watching = watch(given, one);
      try {
        await work(given, dir, one);
      } catch (error) {
        if (error instanceof Waits) notBefore = Date.now() + times.noTool;
        one.end(
          error instanceof NeedsPerson
            ? { result: { kind: "blocked", reason: error.message, tried: [] } }
            : {
                // No tool can do it now: not a crash, and nothing to ask.
                why: error instanceof Waits ? "paused" : "crashed",
                reason: cover(reasonOf(error)),
              },
        );
      }
      await one.run?.close().catch((error) => log(reasonOf(error)));
      at("agent closed");
      await watching;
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
    if (next?.jobId === report.jobId && next.send === "broke-off")
      next.body.why = error.code === "wrong_step" ? "stopped" : "crashed";
    return [];
  };

  /**
   * Runs the tests on a commit that joined two copies, while the job is kept.
   * Nobody has run what the two made together.
   */
  const testJoined = async (
    report: Report,
    repositoryId: string,
    commit: string,
  ) => {
    const { jobId, delivery, token } = report;
    const dir = join(options.data, "work", `joined-${jobId}`);
    const keeping = setInterval(
      () => void server.renew(jobId, delivery, token).catch(() => {}),
      times.ask,
    );
    try {
      return await options.joined(
        report,
        repositoryId,
        commit,
        dir,
        closed.signal,
      );
    } finally {
      clearInterval(keeping);
      await rm(dir, { recursive: true, force: true });
    }
  };

  /** Sends the reports in their order. False when the server is away. */
  const flush = async (): Promise<boolean> => {
    for (;;) {
      const report = state.now().outbox[0];
      if (!report) return true;
      const replace = (reports: Report[]) =>
        change((s) => void s.outbox.splice(0, 1, ...reports));
      const code = report.send === "hand-in" ? report.code : undefined;
      if (code && report.send === "hand-in" && !report.body.commit) {
        try {
          const commit = await git.join(
            code.repositoryId,
            code.itemId,
            code.commit,
            report.jobId,
          );
          at("joined");
          const checks = [...report.body.checks];
          const before = await git.find(
            code.repositoryId,
            itemBranch(code.itemId),
          );
          if (commit !== code.commit && commit !== before) {
            const failed = await testJoined(report, code.repositoryId, commit);
            if (failed) checks.push(failed);
          }
          await replace([
            { ...report, body: { ...report.body, commit, checks } },
          ]);
        } catch (error) {
          // The tests are run again later.
          if (error instanceof Away || closed.signal.aborted) return false;
          await replace(
            error instanceof NeedsPerson
              ? blocked(report, error.message, [], report.body.usage)
              : [
                  brokeOff(
                    report,
                    "crashed",
                    reasonOf(error),
                    report.body.usage,
                  ),
                ],
          );
        }
        continue;
      }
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
        await replace([]);
      } catch (error) {
        if (!(error instanceof Refused)) {
          log(reasonOf(error));
          return false;
        }
        log(`The server did not take a report: ${error.message}`);
        // An update of the app is needed. The work waits for it.
        if (error.code === "runner_out_of_date") return false;
        await change((s) => {
          const [first, next] = s.outbox;
          if (first) s.outbox.splice(0, 1, ...refused(first, next, error));
        });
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
    if (!(await places.free(live.size))) return false;
    const { working, outbox } = state.now();
    const mine = [...Object.keys(working), ...outbox.map((r) => r.jobId)];
    const given = await server.take(options.computer, [...new Set(mine)]);
    at("job taken");
    if (!given) return false;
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
      if (more || closing) continue;
      await new Promise<void>((done) => {
        const timer = setTimeout(done, idle);
        wake = () => {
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
      clearInterval(ticking);
      await flush().catch(() => false);
    },
  };
}

export type Worker = Awaited<ReturnType<typeof createWorker>>;
