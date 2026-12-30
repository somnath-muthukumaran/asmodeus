// Opens the result of a ticket for its person: the code of the ticket in fresh
// folders, and its app in a closed space. Only code, no model. A person has one
// open.
import { randomUUID } from "node:crypto";
import { mkdir, realpath, rm } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import type { OpeningReport, OpeningWork } from "@asmodeus/contracts";
import { neededParts } from "../app/choose.ts";
import { openNeeded } from "../app/open.ts";
import {
  createApps,
  DidNotStart,
  type Limits,
  type Running,
} from "../app/run.ts";
import type { MessageClient } from "../chat/client.ts";
import { foldersOf, readComputer } from "../computer.ts";
import { createLoop } from "../connect/loop.ts";
import { endStarts, tail } from "../connect/start.ts";
import { createGit } from "../jobs/git.ts";
import { Refused } from "../jobs/server.ts";
import { folderName } from "../jobs/worker.ts";

export interface Opening {
  /** The data folder of the runner. The code of the tickets is in it. */
  data: string;
  env: NodeJS.ProcessEnv;
  server: Pick<MessageClient, "takeOpening" | "reportOpening">;
  log?: (text: string) => void;
  toolchains?: string[];
  limits?: Partial<Limits>;
  /** How long a result stays open. */
  keep?: number;
  /** How often it says that it is starting, and that it is open. */
  beat?: number;
  still?: number;
  /** How often it looks whether the app still runs. */
  look?: number;
  idle?: number;
}

const steps = {
  install: "Installing",
  migrate: "Preparing the database of",
  start: "Starting",
};
const notHere = "The code of this ticket is not on this computer.";

/** Settings that nothing here has a value for. The run makes some itself. */
function missingOf(recipe: OpeningWork["recipe"]) {
  const names = (recipe?.parts ?? []).flatMap((part) => {
    const made = [
      ...(part.needs ?? []).map((one) => one.setting),
      part.database?.setting,
    ];
    return part.settings.filter((name) => !made.includes(name));
  });
  return [...new Set(names)].slice(0, 100);
}

type Send = (one: OpeningReport) => Promise<void>;
class NotHere extends Error {}

/** Runs one opening until it is over, and takes all of it away. */
async function open(
  work: OpeningWork,
  options: Opening & { signal: AbortSignal; stop: () => void; last: Send },
) {
  const { data, env, server, signal, stop, last } = options;
  const {
    keep = 60 * 60_000,
    beat = 5000,
    still = 30_000,
    look = 1000,
  } = options;
  const own = join(data, "opening");
  await mkdir(own, { recursive: true, mode: 0o700 });
  const root = await realpath(own);
  const run = join(root, "checkouts", randomUUID());
  const git = createGit({ data, ...(env.PATH ? { path: env.PATH } : {}) });
  const changed = work.changed ?? work.repositories.map((one) => one.id);
  const agreements = work.agreements ?? [];
  const recipe = work.recipe && neededParts(work.recipe, changed, agreements);
  const missing = missingOf(recipe);
  let standIns: string[] = [];
  const hidden = [run, root, await realpath(data)];

  /** Each report says which services were not real. */
  const named = (one: OpeningReport): OpeningReport =>
    standIns.length ? { ...one, standIns } : one;
  // One after the other, so that none arrives after a later one.
  let sending: Promise<void> = Promise.resolve();
  const send = (one: OpeningReport) => {
    sending = sending.then(async () => {
      try {
        await server.reportOpening(work.id, named(one));
      } catch (error) {
        // Nobody waits for it. A server that is away hears the next one.
        if (error instanceof Refused) stop();
      }
    });
    return sending;
  };
  let timer: NodeJS.Timeout | undefined;
  const repeat = (one: () => OpeningReport, every: number) => {
    clearInterval(timer);
    void send(one());
    timer = setInterval(() => void send(one()), every);
  };

  let running: Running | undefined;
  /** What is said when it is over and cleaned up. */
  let end: OpeningReport = { reached: "closed" };
  try {
    let doing = "Getting the code";
    repeat(() => ({ reached: "starting", doing, missing }), beat);
    const commitOf = (id: string) =>
      work.commits.find((c) => c.repositoryId === id)?.commit;
    let checkouts = 0;
    /** The code of these, each in a folder of its own. */
    const checkOut = async (ids: string[]) => {
      const folders: Record<string, string> = {};
      for (const one of work.repositories) {
        if (!ids.includes(one.id)) continue;
        signal.throwIfAborted();
        const commit = commitOf(one.id);
        const at = join(run, String(checkouts++));
        const folder = join(at, folderName(one.name));
        try {
          if (!commit) throw new Error(notHere);
          const { id, place, mainBranch } = one;
          await git.start({ id, place, mainBranch, protectedFiles: [] }, [
            commit,
          ]);
          await git.checkOut(id, commit, folder, join(at, "index"));
        } catch {
          signal.throwIfAborted();
          throw new NotHere(notHere);
        }
        folders[one.id] = folder;
      }
      return folders;
    };
    if (!recipe) {
      await checkOut(changed);
      end = { reached: "tests_only", reason: "There is nothing to open." };
      return;
    }
    const apps = createApps({
      data: root,
      env,
      toolchains:
        options.toolchains ?? foldersOf(await readComputer(env, root)),
      ...(options.limits ? { limits: options.limits } : {}),
    });
    signal.throwIfAborted();
    running = await openNeeded({
      apps,
      recipe,
      changed,
      agreements,
      signal,
      folders: checkOut,
      read: async (id, file) => git.read(id, commitOf(id) ?? "", file),
      replaced: (ids) => {
        standIns = ids;
      },
      at(step, id) {
        const name = work.repositories.find((one) => one.id === id)?.name;
        doing = `${steps[step]} ${name}`;
        void send({ reached: "starting", doing, missing });
      },
    });
    signal.throwIfAborted();
    if (running.testsOnly) {
      const { reason } = running.testsOnly;
      end = { reached: "tests_only", reason, missing };
      return;
    }
    const commands = running.parts().filter((one) => one.kind === "command");
    const printed = tail(
      commands.map((one) => one.output ?? "").join("\n"),
      ...hidden,
    );
    const failed = commands.find((one) => one.code !== 0);
    if (failed) {
      const reason = `It ended with code ${failed.code}.`;
      end = { reached: "failed", reason, lines: printed, missing };
      return;
    }
    const { address } = running;
    if (!address) {
      end = commands.length
        ? { reached: "ran", lines: printed, missing }
        : {
            reached: "tests_only",
            reason: "There is nothing to open.",
            missing,
          };
      return;
    }
    repeat(() => ({ reached: "open", address, missing }), still);
    const until = Date.now() + keep;
    while (!signal.aborted && Date.now() < until) {
      const gone = running
        .parts()
        .some((one) => one.kind === "opens" && one.state === "ended");
      // What is stopped from here ends too.
      if (gone && !signal.aborted) {
        end = {
          reached: "failed",
          reason: "It ended by itself.",
          // The log names a part by the id of its repository.
          lines: tail(
            work.repositories.reduce(
              (log, one) => log.replaceAll(`${one.id}: `, `${one.name}: `),
              running.log(),
            ),
            ...hidden,
          ),
          missing,
        };
        return;
      }
      await sleep(look, undefined, { signal }).catch(() => {});
    }
  } catch (error) {
    signal.throwIfAborted();
    const [first = ""] = (error as Error).message.split("\n");
    end =
      error instanceof DidNotStart
        ? {
            reached: "failed",
            reason: `It did not start: ${first.split(": ").slice(1).join(": ")}`,
            lines: tail(error.lines, ...hidden),
            missing,
          }
        : error instanceof NotHere
          ? { reached: "failed", reason: notHere, missing }
          : {
              reached: "failed",
              reason: tail(first, ...hidden)[0] ?? "It did not start.",
              missing,
            };
  } finally {
    clearInterval(timer);
    // What could not be removed is found again by the next runner.
    await running?.stop().catch(() => {});
    await rm(run, { recursive: true, force: true }).catch(() => {});
    await sending;
    // Over because of us or somebody else: that is all there is to say.
    if (signal.aborted || end.reached === "closed")
      await send({ reached: "closed" });
    else await last(named(end));
  }
}

export async function createOpener(options: Opening) {
  const { server, log, idle } = options;
  await endStarts({
    data: join(options.data, "opening"),
    env: options.env,
  }).catch(() =>
    log?.("What an earlier start left behind could not be removed."),
  );
  let current:
    | { id: string; stop: AbortController; done: Promise<void> }
    | undefined;

  return createLoop<OpeningWork, OpeningReport>({
    take: () => server.takeOpening(),
    send: (work, one) => server.reportOpening(work.id, one),
    wrong: {
      report: {
        reached: "failed",
        reason: "Something went wrong on this computer.",
      },
      did: "Something went wrong with a result.",
      take: "No result was opened.",
    },
    ...(log ? { log } : {}),
    ...(idle ? { idle } : {}),
    async handle(work, doing) {
      const before = current;
      if (work.do === "close") {
        if (before?.id !== work.id) return;
        before.stop.abort();
        return before.done;
      }
      const stop = new AbortController();
      const signal = AbortSignal.any([doing.signal, stop.signal]);
      before?.stop.abort();
      const done = (async () => {
        // Not two at a time, also not while the earlier one is taken away.
        await before?.done.catch(() => {});
        if (signal.aborted) return;
        await open(work, {
          ...options,
          signal,
          stop: () => stop.abort(),
          // Tried until it is there, unless this is over meanwhile.
          last: (one) =>
            Promise.race([
              doing.report(one).catch(() => {}),
              new Promise<void>((over) =>
                signal.addEventListener("abort", () => over(), { once: true }),
              ),
            ]),
        });
      })().catch((error) => {
        // Ended on purpose, so nothing went wrong.
        if (!signal.aborted) throw error;
      });
      current = { id: work.id, stop, done };
      return done;
    },
  });
}
