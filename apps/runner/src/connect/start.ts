// Starts unchanged main of each repository in a closed space, runs its tests,
// and keeps the app running so that a person can look at it.
import { randomUUID } from "node:crypto";
import { mkdir, realpath, rm } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import type {
  FoundRepository,
  MainTests,
  RunPart,
  StartedPart,
  StartReport,
} from "@asmodeus/contracts";
import {
  createApps,
  DidNotStart,
  type Limits,
  type Running,
} from "../app/run.ts";
import { createGit } from "../jobs/git.ts";
import { failingTests, plain } from "../jobs/proof.ts";
import { cover } from "../sandbox/secrets.ts";
import { idOf } from "./read.ts";

export interface Starting {
  /** The folder of the runner for connecting. */
  data: string;
  env: NodeJS.ProcessEnv;
  toolchains: string[];
  limits?: Partial<Limits>;
  /** How long the app stays for a person to look at. */
  keep?: number;
  /** How often it says that it is still at it. */
  beat?: number;
}

const passedIn: RegExp[] = [
  // Vitest and Jest
  /^\s*Tests:?\s+(?:\d+ \w+[,|]?\s*\|?\s*)*?(\d+) passed/gm,
  // Node and TAP
  /^(?:#|ℹ) pass (\d+)/gm,
  // Mocha
  /^\s*(\d+) passing/gm,
  // Pytest
  /^=*\s*(?:\d+ \w+, )*(\d+) passed\b.* in [\d.]+s/gm,
  // Cargo
  /^test result: \w+\. (\d+) passed/gm,
  // PHPUnit
  /^OK \((\d+) tests?/gm,
];
const totals: RegExp[] = [
  // RSpec
  /^(\d+) examples?, (\d+) failures?/gm,
  // Minitest
  /^(\d+) runs, \d+ assertions, (\d+) failures, (\d+) errors/gm,
  // Maven
  /^\[(?:INFO|WARNING|ERROR)\] Tests run: (\d+), Failures: (\d+), Errors: (\d+), Skipped: \d+\s*$/gm,
  // Unittest
  /^Ran (\d+) tests?/gm,
];

/** How many tests the output says have passed, when it says. */
export function passedCount(output: string): number | undefined {
  const text = plain(output);
  for (const pattern of passedIn) {
    const found = [...text.matchAll(pattern)];
    if (found.length) return found.reduce((sum, m) => sum + Number(m[1]), 0);
  }
  for (const pattern of totals) {
    const found = [...text.matchAll(pattern)];
    if (found.length)
      return found.reduce(
        (sum, [, all, a = "0", b = "0"]) =>
          sum + Number(all) - Number(a) - Number(b),
        0,
      );
  }
  return undefined;
}

/** The end of a log, without keys and without where the folders were. */
export const tail = (text: string | string[], ...folders: string[]) =>
  (typeof text === "string" ? text.split("\n") : text)
    .map((line) =>
      folders
        .reduce(
          (all, folder) =>
            all.replaceAll(`${folder}/`, "").replaceAll(folder, "."),
          cover(plain(line)),
        )
        .slice(0, 500),
    )
    .filter((line) => line.trim())
    .slice(-20);

/**
 * The tests of unchanged main. What fails is run twice more, and what does not
 * fail each time is left out.
 */
async function testsOf(
  running: Running,
  folder: string,
  signal: AbortSignal,
): Promise<MainTests> {
  let names: string[] | undefined;
  let last = "";
  for (let time = 0; time < 3; time++) {
    const [result] = await running.tests();
    // Ended from outside, so it says nothing about the tests.
    signal.throwIfAborted();
    if (!result) return { outcome: "did_not_run", failed: [] };
    const passed = passedCount(result.output);
    if (result.code === 0)
      return {
        outcome: "passed",
        ...(passed === undefined ? {} : { passed }),
        failed: [],
      };
    last = result.output;
    // Of tests that did not end, nobody knows what else fails.
    const found =
      result.code === 124
        ? []
        : failingTests(result.output.replaceAll(`${folder}/`, ""));
    names = !names
      ? found
      : found.length
        ? names.filter((name) => found.includes(name))
        : [];
    // Without names they cannot be compared.
    if (!found.length) break;
    // Each run failed another one, so each fails only sometimes.
    if (!names.length)
      return {
        outcome: "passed",
        ...(passed === undefined ? {} : { passed }),
        failed: [],
      };
  }
  const passed = passedCount(last);
  return {
    outcome: "failed",
    ...(passed === undefined ? {} : { passed }),
    failed: (names ?? []).slice(0, 200),
    lines: tail(last, folder),
  };
}

const steps = {
  install: "Installing",
  migrate: "Preparing the database of",
  start: "Starting",
};

export async function startCode(
  repositories: FoundRepository[],
  options: Starting & {
    signal: AbortSignal;
    report: (one: StartReport) => Promise<void>;
  },
) {
  const {
    data,
    env,
    toolchains,
    signal,
    keep = 15 * 60_000,
    beat = 5000,
  } = options;
  await mkdir(data, { recursive: true, mode: 0o700 });
  const git = createGit({ data, ...(env.PATH ? { path: env.PATH } : {}) });
  const run = join(await realpath(data), "checkouts", randomUUID());
  const apps = createApps({
    data,
    env,
    toolchains,
    ...(options.limits ? { limits: options.limits } : {}),
  });
  const parts: StartedPart[] = repositories.map((one) => ({
    key: one.key,
    went: "waiting",
  }));
  const state: StartReport = { done: false, parts };
  const open: Running[] = [];
  let doing = "";
  let sending: Promise<void> = Promise.resolve();
  const send = () => {
    const now = structuredClone({ ...state, ...(doing ? { doing } : {}) });
    sending = sending.then(() => options.report(now)).catch(() => {});
    return sending;
  };
  const beating = setInterval(send, beat);
  const say = (text: string) => {
    doing = text;
    void send();
  };

  let checkouts = 0;
  /** A fresh folder of main for one run. */
  const checkOut = async (one: FoundRepository) => {
    const id = idOf(one.place);
    const source = {
      id,
      place: one.place,
      mainBranch: one.mainBranch as string,
      protectedFiles: [],
    };
    const commit = await git.start(source, [one.commit]);
    const at = join(run, String(checkouts++));
    const folder = join(
      at,
      one.name.replace(/[^\w.-]+/g, "-").replace(/^\.+/, "") || "repository",
    );
    await git.checkOut(id, commit, folder, join(at, "index"));
    return folder;
  };

  const one = async (repository: FoundRepository, part: StartedPart) => {
    const { name, missing } = repository;
    const {
      kind,
      install,
      start,
      test,
      address,
      readyWhen,
      settings,
      database,
    } = repository.run;
    const notRun = (problem: string) => {
      part.went = "not_started";
      part.problem = problem;
      if (test) part.tests = { outcome: "did_not_run", failed: [] };
    };
    if (repository.git !== "ready" || !repository.commit)
      return notRun("It has no commit yet.");
    if (missing.length)
      return notRun(
        `${missing.map((m) => m.name).join(" and ")} is not on this computer.`,
      );
    const recipe: RunPart = {
      repositoryId: "one",
      kind,
      settings,
      ...(install ? { install } : {}),
      ...(start && kind !== "tests_only" ? { start } : {}),
      ...(test ? { tests: test } : {}),
      ...(address ? { address } : {}),
      ...(readyWhen ? { readyWhen } : {}),
      ...(database ? { database } : {}),
    };
    let folder = "";
    const opened = async (given: RunPart) => {
      folder = await checkOut(repository);
      const running = await apps.open({
        recipe: { parts: [given] },
        folders: { one: folder },
        signal,
        at: (step) => say(`${steps[step]} ${name}`),
      });
      open.push(running);
      return running;
    };
    const tested = async (running: Running) => {
      if (!test) {
        part.tests = { outcome: "did_not_run", failed: [] };
        return;
      }
      say(`Running the tests of ${name}`);
      part.tests = await testsOf(running, folder, signal);
    };
    let running: Running | undefined;
    try {
      running = await opened(recipe);
      const [now] = running.parts();
      if (running.testsOnly) {
        state.testsOnly = running.testsOnly.reason;
        part.went = "not_started";
      } else if (now?.kind === "opens") {
        part.went = "started";
        state.address = now.address as string;
      } else if (now?.kind === "command") {
        part.went = now.code === 0 ? "ran" : "failed";
        if (now.code !== 0) part.problem = `It ended with code ${now.code}.`;
        part.lines = tail(now.output ?? "", folder);
      } else part.went = "not_started";
      await send();
      await tested(running);
    } catch (error) {
      signal.throwIfAborted();
      part.went = "failed";
      if (!(error instanceof DidNotStart)) {
        part.problem = cover(
          error instanceof Error ? error.message : "It did not start.",
        );
        if (test) part.tests = { outcome: "did_not_run", failed: [] };
        return;
      }
      part.problem = `It did not start: ${(error.message.split("\n")[0] as string).split(": ").slice(1).join(": ")}`;
      part.lines = tail(error.lines, folder);
      // The tests may run without the app.
      const again = error.step === "start" || error.step === "ready";
      if (test) part.tests = { outcome: "did_not_run", failed: [] };
      if (again && test) {
        const { start: _, ...rest } = recipe;
        try {
          await tested(await opened({ ...rest, kind: "tests_only" }));
        } catch {
          signal.throwIfAborted();
        }
      }
    } finally {
      // What a person cannot look at goes at once.
      if (part.went !== "started") await running?.stop().catch(() => {});
    }
  };

  try {
    void send();
    for (const [i, repository] of repositories.entries()) {
      signal.throwIfAborted();
      try {
        await one(repository, parts[i] as StartedPart);
        signal.throwIfAborted();
      } catch {
        signal.throwIfAborted();
        Object.assign(parts[i] as StartedPart, {
          went: "failed",
          problem: "It could not be read.",
        });
      }
      await send();
    }
    clearInterval(beating);
    doing = "";
    state.done = true;
    await send();
    if (!state.address) return;
    const late = await sleep(keep, true, { signal }).catch(() => false);
    if (!late) return;
    delete state.address;
    await send();
  } finally {
    clearInterval(beating);
    await Promise.all(open.map((running) => running.stop().catch(() => {})));
    await rm(run, { recursive: true, force: true });
    await sending;
  }
}

/** Ends and removes what a killed runner left behind. */
export async function endStarts({ data, env }: Pick<Starting, "data" | "env">) {
  await mkdir(data, { recursive: true, mode: 0o700 });
  await createApps({ data, env }).endLeft();
  await rm(join(data, "checkouts"), { recursive: true, force: true });
}
