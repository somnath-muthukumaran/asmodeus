// Opens the result of a ticket for its person: the code of the ticket in fresh
// folders, and its app in a closed space. Only code, no model. A person has one
// open.
import { randomUUID } from "node:crypto";
import { mkdir, realpath, rm } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import type {
  CaughtEmail,
  OpeningReport,
  OpeningWork,
} from "@asmodeus/contracts";
import { neededParts } from "../app/choose.ts";
import { openNeeded } from "../app/open.ts";
import {
  createApps,
  DidNotStart,
  type Limits,
  type Running,
} from "../app/run.ts";
import type { TestKey } from "../by-app.ts";
import type { MessageClient } from "../chat/client.ts";
import { foldersOf, readComputer } from "../computer.ts";
import { settingsOf } from "../connect/detect.ts";
import { createLoop } from "../connect/loop.ts";
import { endStarts, tail } from "../connect/start.ts";
import { createGit } from "../jobs/git.ts";
import { Refused } from "../jobs/server.ts";
import { folderName } from "../jobs/worker.ts";
import { covered } from "../sandbox/secrets.ts";
import { type Mailbox, mailValues, openMailbox } from "./mailbox.ts";
import {
  newSigningSecret,
  pathOf,
  play,
  samples,
  signs,
  usesPayments,
} from "./played.ts";

export interface Opening {
  /** The data folder of the runner. The code of the tickets is in it. */
  data: string;
  env: NodeJS.ProcessEnv;
  server: Pick<MessageClient, "takeOpening" | "reportOpening">;
  log?: (text: string) => void;
  /** The test keys that the person gave for an app. */
  keys?: (appId: string) => TestKey[];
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
function missingOf(recipe: OpeningWork["recipe"], given: string[]) {
  const names = (recipe?.parts ?? []).flatMap((part) => {
    const made = [
      ...(part.needs ?? []).map((one) => one.setting),
      part.database?.setting,
    ];
    return part.settings.filter(
      (name) => !made.includes(name) && !given.includes(name),
    );
  });
  return [...new Set(names)].slice(0, 100);
}

/** Plays a recorded message to the app that is open. */
type Play = (one: NonNullable<OpeningWork["play"]>) => Promise<void>;
type Send = (one: OpeningReport) => Promise<void>;
class NotHere extends Error {}

/** Runs one opening until it is over, and takes all of it away. */
async function open(
  work: OpeningWork,
  options: Opening & {
    signal: AbortSignal;
    stop: () => void;
    last: Send;
    /** Hears how a message can be played, once the app is open. */
    plays: (play: Play) => void;
  },
) {
  const { data, env, server, signal, stop, last, plays } = options;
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
  let missing: string[] = [];
  const keys = options.keys?.(work.repositories[0]?.appId ?? "") ?? [];
  let mailbox: Mailbox | undefined;
  /** An email is shown as it is, so that a link in it works. Keys are not. */
  const withoutKeys = (one: CaughtEmail): CaughtEmail => {
    const hide = (text: string) =>
      keys
        .filter(({ value }) => value.length >= 4)
        .reduce((all, { value }) => all.replaceAll(value, covered), text);
    return { ...one, subject: hide(one.subject), text: hide(one.text) };
  };
  let messages: OpeningReport["messages"];
  let standIns: string[] = [];
  let elsewhere: string[] = [];
  const hidden = [run, root, await realpath(data)];

  /** Each report says which services were not real. */
  const named = (one: OpeningReport): OpeningReport => ({
    ...one,
    ...(standIns.length ? { standIns } : {}),
    ...(elsewhere.length ? { elsewhere } : {}),
    ...(mailbox?.emails().length
      ? { emails: mailbox.emails().map(withoutKeys) }
      : {}),
    ...(messages && one.reached === "open" ? { messages } : {}),
  });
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
    const fetchCode = async (one: OpeningWork["repositories"][number]) => {
      const commit = commitOf(one.id);
      if (!commit) throw new Error(notHere);
      const { id, place, mainBranch } = one;
      await git.start({ id, place, mainBranch, protectedFiles: [] }, [commit]);
      return commit;
    };
    /** The code of these, each in a folder of its own. */
    const checkOut = async (ids: string[]) => {
      const folders: Record<string, string> = {};
      for (const one of work.repositories) {
        if (!ids.includes(one.id)) continue;
        signal.throwIfAborted();
        const at = join(run, String(checkouts++));
        const folder = join(at, folderName(one.name));
        try {
          const commit = await fetchCode(one);
          await git.checkOut(one.id, commit, folder, join(at, "index"));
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
    // The ticket may have added a setting that the recipe does not know yet.
    const files: string[] = [];
    for (const part of recipe.parts) {
      const one = work.repositories.find((r) => r.id === part.repositoryId);
      if (!one) continue;
      const commit = await fetchCode(one).catch(() => {
        signal.throwIfAborted();
        throw new NotHere(notHere);
      });
      const paths = await git.paths(one.id, commit);
      files.push(...paths);
      const named = await settingsOf({
        paths,
        read: (path) => git.read(one.id, commit, path),
      });
      part.settings = [...new Set([...part.settings, ...named])];
    }
    const settings = [...new Set(recipe.parts.flatMap((one) => one.settings))];
    const own = Object.fromEntries(keys.map((one) => [one.name, one.value]));
    const signing = newSigningSecret();
    for (const name of settings) if (signs(name)) own[name] ??= signing;
    const values: Record<string, string> = {};
    // Tells the page at once that an email came, or how a message was taken.
    let again = () => {};
    const mails = mailValues(0);
    if (settings.some((name) => Object.hasOwn(mails, name))) {
      mailbox = await openMailbox(() => again());
      for (const [name, value] of Object.entries(mailValues(mailbox.port)))
        if (!Object.hasOwn(own, name)) values[name] = value;
    }
    missing = missingOf(recipe, [...Object.keys(own), ...Object.keys(values)]);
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
      given: {
        settings: own,
        values,
        ports: mailbox ? [mailbox.port] : [],
        hosts: Object.fromEntries(
          keys.flatMap((one) => (one.host ? [[one.name, one.host]] : [])),
        ),
      },
      read: async (id, file) => git.read(id, commitOf(id) ?? "", file),
      replaced: (ids) => {
        standIns = ids;
      },
      elsewhere: (ids) => {
        elsewhere = ids;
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
    const isOpen = (): OpeningReport => ({ reached: "open", address, missing });
    again = () => {
      if (!signal.aborted) void send(isOpen());
    };
    if (usesPayments(settings)) {
      const offered = { path: pathOf(files), samples };
      messages = offered;
      const secret = settings.find(signs);
      plays(async ({ sample, path }) => {
        const last = await play({
          address,
          path,
          sample,
          secret: secret ? (own[secret] as string) : signing,
          signal,
        });
        messages = { ...offered, path, last };
        again();
      });
    }
    repeat(isOpen, still);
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
    mailbox?.close();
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
    | { id: string; stop: AbortController; done: Promise<void>; play?: Play }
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
      if (work.do === "play") {
        if (before?.id === work.id && work.play) await before.play?.(work.play);
        return;
      }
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
          plays: (one) => {
            if (current?.id === work.id) current.play = one;
          },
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
