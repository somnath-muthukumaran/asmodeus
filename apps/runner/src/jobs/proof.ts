// Tests a commit in fresh folders in a closed space, and says what the result
// means. Only what the runner has seen here counts as done. Code does all of it,
// no agent.
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, realpath, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import type {
  ByHandTests,
  Failure,
  JobMaterial,
  Repository as Known,
  NewTest,
  TestPicture,
  TestRun,
} from "@asmodeus/contracts";
import { neededParts } from "../app/choose.ts";
import { hasDocker, noDocker } from "../app/database.ts";
import { createLog } from "../app/log.ts";
import { openNeeded } from "../app/open.ts";
import { createApps, DidNotStart, type Limits, within } from "../app/run.ts";
import { readComputer } from "../computer.ts";
import { detect } from "../connect/detect.ts";
import { givePorts } from "../sandbox/ports.ts";
import { createProgramSpace, endGroup } from "../sandbox/program.ts";
import { cover, coverAll } from "../sandbox/secrets.ts";
import { findBreaks, saysBreak } from "./breaks.ts";
import { type Git, NeedsPerson } from "./git.ts";
import { collectPictures, type Picture } from "./pictures.ts";
import { Refused, type ServerClient } from "./server.ts";
import { type Proving, replace } from "./state.ts";
import { folderName, type Repository } from "./worker.ts";

type Commands = Known["commands"];

export const nothing = "Nothing was tested: no commands are set.";
export const noTestCommand = "There is no test command. The build works.";

/** A repository of the app at the commit it is tested at. */
export interface Tested {
  repository: Known;
  commit: string;
}

interface Failed {
  outcome: "failed";
  happened: string;
  /** The failing tests. Empty when the output names none. */
  names: string[];
  log: string;
  command: string;
  /** It ended while installing. */
  installs?: boolean;
  /** It did not end by itself. */
  late?: boolean;
}

/** One run. `built`: all works, and there is no test to run. */
export type Ran = (
  | { outcome: "nothing" | "built" | "passed"; log?: string }
  | Failed
) & {
  pictures?: Picture[];
  /** Repositories that were answered from their description. */
  standIns?: string[];
};

/** The job that a result is for. */
export interface Sender {
  jobId: string;
  delivery: number;
  token: string;
}

export interface Asked {
  /** A folder that goes when the delivery goes. */
  dir: string;
  material: JobMaterial;
  /** The repository that is judged. */
  own: Known;
  /** All repositories, the judged one at its commit. */
  all: Tested[];
  /** The repositories that the ticket changed. */
  changed: string[];
  /** Where the judged repository started. */
  base: string;
  /** What a person had tried when they asked for the change. */
  tried?: string;
  signal: AbortSignal;
  /** With it, the pictures of the run are sent to the server. */
  sender?: Sender;
  /** A commit whose kept result is not read: a person asked to run it again. */
  fresh?: string;
}

/** What a commit does when it is run often enough. */
interface Settled {
  outcome: "nothing" | "built" | "passed" | "failed";
  /** What failed in every run. */
  names: string[];
  /** What failed in each run. Empty when a run named nothing. */
  runs: string[][];
  unreliable: string[];
  happened: string;
  log: string;
  /** The end of what the tests wrote. Results that were kept before lack it. */
  end?: string;
  /** Repositories that were answered from their description. */
  standIns?: string[];
}

// Built from a number, so that no control character stands in the source.
const colours = new RegExp(
  `${String.fromCharCode(27)}\\[[0-?]*[ -/]*[@-~]`,
  "g",
);
export const plain = (text: string) => text.replace(colours, "");

// How Go, Vitest and Jest, pytest, TAP and Node, Cargo, RSpec, Minitest,
// Gradle and PHPUnit name a failed test.
const patterns = [
  /^\s*--- FAIL: (\S+)/,
  /^\s*FAIL\s+(\S.*? > .+)$/,
  /^\s*● (.+)$/,
  /^\s*[✕×✖] (.+)$/,
  /^FAILED\s+(\S.*?::.+?)(?:\s+-\s.*)?$/,
  /^\s*not ok \d+(?:\s+-)?\s+(.+)$/,
  /^test (.+?) \.\.\. FAILED\s*$/,
  // A whole file or package that could not be run.
  /^\s*FAIL\s+(\S+) \[ .+ \]$/,
  /^FAIL\s+(\S+ \[(?:build|setup) failed\])/,
  /^ERROR\s+(\S+)/,
  /(Unhandled (?:Errors?|Rejection))/,
  /^rspec \S+ # (.+)$/,
  /^([\w:]+#test_\w+)/,
  /^(\S.* > .+) FAILED$/,
  /^\d+\) ([\w\\]+::\w+)/,
];
const file = /^\s*FAIL\s+(\S+)/;
const goPackage = /^(FAIL|ok)\s+(\S+)\s+[\d.]+s$/;
/** More names than this are not compared: a cut list would hide some. */
const mostNames = 5000;
/** Lines that look like a test and are none. */
const noName =
  /^(failing tests:|\d+ problems?\b|Console$|Test suite failed to run)/;
const duration =
  /(\s+\(\d+(\.\d+)?\s*m?s\)|\s+\d+(\.\d+)?\s*m?s|\s+\[.*\d+\s*m?s.*\])$/;

const nameIn = (line: string) => {
  for (const pattern of patterns) {
    const found = pattern.exec(line)?.[1]?.trim();
    if (!found || /#\s*(TODO|SKIP)\b/i.test(found)) continue;
    const name = found
      .replace(/\s+#.*$/, "")
      .replace(duration, "")
      .trim();
    if (name && !noName.test(name)) return name;
  }
  return undefined;
};

/** Mocha lists what failed at the end, each name over several lines. */
function ofMocha(output: string): string[] {
  const at = output.search(/^\s*\d+ failing\s*$/m);
  if (at < 0) return [];
  return [
    ...output
      .slice(at)
      .matchAll(/^ *\d+\) (.*(?<!:)\n(?: +\S.*(?<!:)\n)*? *.*):$/gm),
  ].map(([, name]) => (name as string).trim().replace(/\s*\n\s*/g, " "));
}

/**
 * The failing tests that the output names, each once. A file or a package that
 * failed without naming a test counts by its own name, so that it is not
 * overlooked beside a test that is named.
 */
export function failingTests(output: string): string[] {
  const all = new Set<string>();
  const add = (name: string) => all.add(cover(name).slice(0, 500));
  let last = "";
  let named = false;
  for (const raw of plain(output).split("\n")) {
    const line = raw.replace(/\r$/, "");
    const [, ended, name] = goPackage.exec(line) ?? [];
    if (name) {
      if (ended === "FAIL" && !named) add(name);
      named = false;
      continue;
    }
    last = file.exec(line)?.[1] ?? last;
    if (/^\s*● Test suite failed to run/.test(line)) add(last || "a test file");
    const found = nameIn(line);
    if (!found) continue;
    add(found);
    named = true;
  }
  for (const name of ofMocha(plain(output))) add(name);
  if (all.size > mostNames) return [];
  const names = [...all];
  // Some tools name a test once alone and once with where it lies.
  const short = new Set(
    names.flatMap((name) =>
      [...name.matchAll(/ [>›] /g)].map((at) => name.slice(at.index + 3)),
    ),
  );
  return names.filter((name) => !short.has(name));
}

/**
 * Whether the name of a test carries the mark of a journey. Some languages allow
 * no spaces or lines in a name.
 */
export const carries = (name: string, mark: string) =>
  new RegExp(
    `${(mark.match(/[a-z]+|\d+/gi) ?? []).join("[^\\p{L}\\p{N}]*")}(?!\\d)`,
    "iu",
  ).test(name);

/** Only its letters and numbers: a quotation mark or a line break is no other reason. */
const bare = (text: string) =>
  ` ${text.replace(/[^\p{L}\p{N}]+/gu, " ").trim()} `;
/** Whether an output has these words, in this order. */
export const says = (output: string, words: string) =>
  output.includes(words) ||
  (!!bare(words).trim() && bare(output).includes(bare(words)));

const logRoom = 4000;
/** The end of what was written. */
const endOf = (log: string) => cover(plain(log)).slice(-logRoom).toWellFormed();
/** The part of a log around the first failure, or its end. */
function excerpt(log: string) {
  const text = cover(plain(log));
  if (text.length <= logRoom) return text;
  let at = 0;
  for (const line of text.split("\n")) {
    if (nameIn(line)) {
      const from = Math.max(0, Math.min(at - 500, text.length - logRoom));
      return text.slice(from, from + logRoom);
    }
    at += line.length + 1;
  }
  return text.slice(-logRoom);
}

const failure = (
  check: string,
  expected: string,
  happened: string,
  log = "",
): Failure => ({
  check,
  expected,
  happened: cover(happened),
  log: excerpt(log),
  tried: [],
});

/** The names without the folder, which is another one in each run. */
const namesIn = (output: string, folder: string) =>
  failingTests(output.replaceAll(`${folder}/`, ""));

const listed = (names: string[]) =>
  names.length > 20
    ? `${names.slice(0, 20).join(", ")} and ${names.length - 20} more`
    : names.join(", ");

const both = <T>(a: T[], b: T[]) => [...new Set([...a, ...b])];

/** Two failures as one. Without names for one of them there are none at all. */
const together = (all: Failed[]): Failed => {
  const [first] = all as [Failed, ...Failed[]];
  return {
    ...first,
    happened: all.map((one) => one.happened).join(" "),
    names: all.every((one) => one.names.length)
      ? all.reduce<string[]>((names, one) => both(names, one.names), [])
      : [],
    log: all.map((one) => one.log).join("\n"),
    installs: all.some((one) => one.installs),
    late: all.some((one) => one.late),
  };
};

export function createProof(options: {
  data: string;
  env: NodeJS.ProcessEnv;
  server: ServerClient;
  git: Git;
  repository(id: string): Promise<Repository>;
  /** Folders of the languages that the commands need. */
  toolchains?: (material: JobMaterial) => Promise<string[]>;
  limits?: Partial<Limits>;
  /** For tests: stands for one run in a closed space. */
  once?: (asked: Asked) => Promise<Ran>;
  /** How long all pictures of a run may take to be sent. */
  pictureTime?: number;
}) {
  const { data, env, server, git, repository } = options;
  const limits = { install: 600_000, command: 1_800_000, ...options.limits };
  const appsWith = (toolchains: string[]) =>
    createApps({
      data,
      env,
      toolchains,
      ...(options.limits ? { limits: options.limits } : {}),
    });
  const toolchainsFor = async (material: JobMaterial) =>
    (await options.toolchains?.(material)) ?? [
      dirname(dirname(process.execPath)),
    ];

  /**
   * Installs, builds and tests in a closed space. The registries can only be
   * reached while it installs.
   */
  const run = async (
    folder: string,
    beside: string[],
    commands: Commands,
    toolchains: string[],
    signal: AbortSignal,
  ): Promise<Ran> => {
    const { install, build, test } = commands;
    if (!install && !build && !test) return { outcome: "nothing" };
    // Below the folder of apps, where a runner that was killed is cleaned up.
    const all = join(await realpath(data), "apps");
    await mkdir(all, { recursive: true, mode: 0o700 });
    const own = await mkdtemp(join(all, "r-"));
    const dir = join(own, "spaces", "0");
    await mkdir(dir, { recursive: true });
    await mkdir(join(own, "tmp"));
    const ports = await givePorts();
    const space = await createProgramSpace({
      dir,
      tmp: join(own, "tmp"),
      writable: [],
      readOnly: beside,
      toolchains,
      ports: ports.ports,
      folder,
    });
    const halt = () => void space.end().catch(() => {});
    signal.addEventListener("abort", halt, { once: true });
    const log = createLog(cover);
    let written = "";
    try {
      for (const [name, command] of Object.entries({ install, build, test })) {
        if (!command) continue;
        signal.throwIfAborted();
        const installs = name === "install";
        const child = await space.start(
          command,
          {},
          installs ? { registry: true } : { reaches: ports.ports },
        );
        if (signal.aborted) endGroup(child);
        const program = log.follow(name, child);
        const limit = installs ? limits.install : limits.command;
        const code = await within(program.ended, limit);
        // Also ends what was left with a way out.
        await space.end();
        signal.throwIfAborted();
        const output = program.output();
        if (name === "test") written = output;
        if (code === 0) continue;
        return {
          outcome: "failed",
          happened:
            code === undefined
              ? `“${command}” did not finish within ${limit / 1000} seconds.`
              : `“${command}” ended with code ${code}.`,
          // What an install or a build writes is not read for names, and of
          // tests that did not end, nobody knows what else fails.
          names:
            name === "test" && code !== undefined
              ? namesIn(output, folder)
              : [],
          log: output,
          command,
          installs,
          late: code === undefined,
        };
      }
      return test ? { outcome: "passed", log: written } : { outcome: "built" };
    } finally {
      signal.removeEventListener("abort", halt);
      await space.end();
      ports.giveBack();
      await rm(own, { recursive: true, force: true }).catch(() => {});
    }
  };

  /** The parts of the app that are started for what was changed. */
  const recipeOf = ({ material, changed }: Asked) =>
    material.recipe &&
    neededParts(material.recipe, changed, material.agreements);

  /** One run of the repository, with the others beside it. */
  const inSpace = async (asked: Asked): Promise<Ran> => {
    let standIns: string[] = [];
    const ran = await runOnce(asked, (ids) => {
      standIns = ids;
    });
    return standIns.length ? { ...ran, standIns } : ran;
  };
  const runOnce = async (
    asked: Asked,
    replaced: (ids: string[]) => void,
  ): Promise<Ran> => {
    const { dir, material, own, all, signal } = asked;
    const recipe = recipeOf(asked);
    const toolchains = await toolchainsFor(material);
    const apps = appsWith(toolchains);
    await mkdir(dir, { recursive: true, mode: 0o700 });
    // Fresh each time. Their names are those of the repositories.
    const at = await mkdtemp(join(dir, "test-"));
    const folders: Record<string, string> = {};
    let checkouts = 0;
    const checkOut = async ({ repository, commit }: Tested) =>
      git.checkOut(
        repository.id,
        commit,
        folders[repository.id] as string,
        join(at, `${checkouts++}.index`),
      );
    for (const one of all) {
      let name = folderName(one.repository.name);
      while (Object.values(folders).includes(join(at, name))) name += "-2";
      folders[one.repository.id] = join(at, name);
      await checkOut(one);
    }
    let starts = 0;
    /** Those of a start. One that failed took its own away. */
    const foldersFor = async (ids: string[]) => {
      const again = starts++ > 0;
      for (const one of all)
        if (again && ids.includes(one.repository.id)) await checkOut(one);
      return Object.fromEntries(ids.map((id) => [id, folders[id] as string]));
    };
    const folder = folders[own.id] as string;
    const beside = Object.values(folders).filter((one) => one !== folder);
    const nameOf = (id: string) =>
      all.find((a) => a.repository.id === id)?.repository.name ?? id;
    const tested = recipe?.parts.some(
      (p) => p.repositoryId === own.id && p.tests,
    );
    const broken: Failed[] = [];
    const said: string[] = [];
    let ran = false;
    let running: Awaited<ReturnType<typeof apps.open>> | undefined;
    try {
      if (recipe) {
        running = await openNeeded({
          apps,
          recipe,
          changed: asked.changed,
          agreements: material.agreements,
          folders: foldersFor,
          read: async (id, file) =>
            git.read(
              id,
              all.find((one) => one.repository.id === id)?.commit ?? "",
              file,
            ),
          signal,
          replaced,
        });
        for (const part of running.parts())
          if (part.code)
            return {
              outcome: "failed",
              happened: "A part of the app ended with an error.",
              names: [],
              log: part.output ?? running.log(),
              command: "the app",
            };
        const results = await running.tests();
        signal.throwIfAborted();
        ran = results.length > 0;
        said.push(...results.map((r) => r.output));
        for (const one of results.filter((r) => r.code !== 0))
          broken.push({
            outcome: "failed",
            happened: `The tests of ${nameOf(one.repositoryId)} ended with code ${one.code}.`,
            // Of tests that did not end, nobody knows what else fails.
            names: one.code === 124 ? [] : namesIn(one.output, at),
            log: one.output,
            command: `the tests of ${nameOf(one.repositoryId)}`,
            late: one.code === 124,
          });
      }
      const found: Ran = tested
        ? { outcome: "passed" }
        : await run(folder, beside, own.commands, toolchains, signal);
      if (found.outcome === "failed") broken.push(found);
      else if (found.log) said.push(found.log);
      const testsRan =
        ran ||
        (!tested &&
          (found.outcome === "passed" ||
            (found.outcome === "failed" &&
              found.command === own.commands.test)));
      let pictures: Picture[] = [];
      if (testsRan && asked.sender) {
        // Else what still runs could change a file while it is read.
        await running?.halt();
        const looked = [];
        for (const { repository, commit } of all)
          looked.push({
            folder: folders[repository.id] as string,
            committed: new Set(await git.paths(repository.id, commit)),
            ...(repository.id === own.id
              ? {}
              : { before: `${folderName(repository.name)}/` }),
          });
        pictures = await collectPictures(looked).catch(() => []);
      }
      const seen = pictures.length ? { pictures } : {};
      if (broken.length) return { ...together(broken), ...seen };
      if (ran || found.outcome === "passed")
        return { outcome: "passed", log: said.join("\n"), ...seen };
      return { outcome: recipe ? "built" : found.outcome } as Ran;
    } catch (error) {
      signal.throwIfAborted();
      if (!(error instanceof DidNotStart)) throw error;
      const happened = (error.message.split("\n")[0] as string).replace(
        error.part,
        nameOf(error.part),
      );
      return {
        outcome: "failed",
        happened,
        names: [],
        log: error.lines.join("\n"),
        command: "the start of the app",
        installs: error.step === "install",
        late: happened.endsWith("It took too long."),
      };
    } finally {
      await running?.stop();
    }
  };
  const once = options.once ?? inSpace;

  /** Where the result of a commit is kept. */
  const keptAt = (asked: Asked, commit: string) => {
    const { own, all } = asked;
    const name = createHash("sha256")
      .update(
        JSON.stringify([
          own.id,
          commit,
          all
            .filter((one) => one.repository.id !== own.id)
            .map((one) => `${one.repository.id} ${one.commit}`)
            .sort(),
          own.commands,
          recipeOf(asked) ?? null,
          // These were real. Of the others some may have been made up.
          [...asked.changed].sort(),
        ]),
      )
      .digest("hex");
    return join(data, "proof", `${name}.json`);
  };
  const at = (asked: Asked, commit: string): Asked => ({
    ...asked,
    all: asked.all.map((one) =>
      one.repository.id === asked.own.id ? { ...one, commit } : one,
    ),
  });

  /**
   * Runs a commit, and again twice when it fails. The result is kept, and used
   * again instead of running.
   */
  const settle = async (
    asked: Asked,
    commit: string,
  ): Promise<Settled & { pictures?: Picture[] }> => {
    const path = keptAt(asked, commit);
    if (asked.fresh === commit) await rm(path, { force: true });
    else {
      const kept = await readFile(path, "utf8")
        .then((text) => JSON.parse(text) as Settled)
        .catch(() => undefined);
      if (kept) return kept;
    }
    const failed: Failed[] = [];
    let passed: Ran["outcome"] | undefined;
    let written = "";
    let pictures: Picture[] | undefined;
    let standIns: string[] = [];
    while (failed.length < 3 && !passed) {
      asked.signal.throwIfAborted();
      const ran = await once(at(asked, commit));
      asked.signal.throwIfAborted();
      pictures = ran.pictures ?? pictures;
      standIns = both(standIns, ran.standIns ?? []);
      if (ran.outcome === "failed") failed.push(ran);
      else {
        passed = ran.outcome;
        written = ran.log ?? "";
      }
    }
    const [first] = failed;
    const all = failed.reduce<string[]>((a, one) => both(a, one.names), []);
    let settled: Settled = {
      outcome: passed ?? "failed",
      names: [],
      runs: [],
      unreliable: [],
      happened: "",
      log: "",
    };
    if (first && passed) {
      const commands = failed.filter((one) => !one.installs);
      settled.unreliable = all.length
        ? all
        : commands.slice(0, 1).map((one) => cover(one.command));
    } else if (first) {
      const named = failed.every((one) => one.names.length);
      settled = {
        ...settled,
        names: named
          ? all.filter((name) =>
              failed.every((one) => one.names.includes(name)),
            )
          : [],
        runs: named ? failed.map((one) => one.names) : [],
        happened: first.happened,
        log: excerpt(first.log),
      };
    }
    const end = endOf(passed ? written : (first?.log ?? ""));
    settled = coverAll({
      ...settled,
      ...(end ? { end } : {}),
      ...(standIns.length ? { standIns } : {}),
    });
    const ended = failed.every((one) => !one.installs && !one.late);
    const worth = settled.outcome === "passed" || settled.outcome === "failed";
    if (ended && worth) {
      await mkdir(dirname(path), { recursive: true, mode: 0o700 });
      // Without it the commit is only run again.
      await replace(path, JSON.stringify(settled)).catch(() => {});
    }
    // Pictures are never kept.
    return { ...settled, ...(pictures ? { pictures } : {}) };
  };

  /** Sends the pictures. What does not get there in time is left out. */
  const sendPictures = async (
    { sender, signal }: Asked,
    pictures: Picture[],
  ): Promise<TestPicture[]> => {
    const sent: TestPicture[] = [];
    if (!sender) return sent;
    const late = new AbortController();
    const timer = setTimeout(() => late.abort(), options.pictureTime ?? 10_000);
    const until = AbortSignal.any([signal, late.signal]);
    const over = new Promise<never>((_, failed) =>
      until.addEventListener("abort", () => failed(new Error("Too late."))),
    );
    over.catch(() => {});
    try {
      for (const { name, bytes } of pictures) {
        if (until.aborted) break;
        try {
          const { jobId, token, delivery } = sender;
          const kept = await Promise.race([
            server.keepPicture(jobId, token, delivery, name, bytes, until),
            over,
          ]);
          // The same picture twice is one.
          if (!sent.some((one) => one.id === kept.id)) sent.push(kept);
        } catch (error) {
          // A refusal is about this one. Else the server is away.
          if (!(error instanceof Refused)) break;
        }
      }
    } finally {
      clearTimeout(timer);
    }
    return sent;
  };

  const testRun = (
    { own, all }: Asked,
    outcome: TestRun["outcome"],
    more: Partial<TestRun> = {},
  ): TestRun => ({
    repositoryId: own.id,
    commit: all.find((one) => one.repository.id === own.id)?.commit as string,
    outcome,
    ...more,
    known: (more.known ?? []).slice(0, 200),
    unreliable: (more.unreliable ?? []).slice(0, 200),
  });

  /** The tests of the repository on its commit, compared with where it began. */
  const judge = async (asked: Asked): Promise<TestRun> => {
    const { run, pictures, standIns } = await compare(asked);
    const sent = pictures ? await sendPictures(asked, pictures) : [];
    return {
      ...run,
      ...(sent.length ? { pictures: sent } : {}),
      ...(standIns ? { standIns } : {}),
    };
  };
  /** The same, with the names of the tests that count as failed. */
  const compare = async (
    asked: Asked,
  ): Promise<{
    run: TestRun;
    wrong: string[];
    pictures?: Picture[];
    standIns?: string[];
  }> => {
    const commit = testRun(asked, "passed").commit;
    const now = await settle(asked, commit);
    const { unreliable, pictures } = now;
    const shown = {
      ...(pictures ? { pictures } : {}),
      ...(now.standIns ? { standIns: now.standIns } : {}),
    };
    const log = now.end ? { log: now.end } : {};
    const good = (run: TestRun) => ({
      run: run.outcome === "passed" ? { ...run, ...log } : run,
      wrong: [],
      ...shown,
    });
    if (now.outcome === "nothing")
      return good(testRun(asked, "not_run", { reason: nothing }));
    if (now.outcome === "built")
      return good(
        testRun(asked, "not_run", { reason: noTestCommand, unreliable }),
      );
    if (now.outcome === "passed")
      return good(testRun(asked, "passed", { unreliable }));
    const before =
      asked.base === commit ? now : await settle(asked, asked.base);
    const journeys = asked.material.journeys ?? [];
    const isOf = (name: string, holds: boolean) =>
      journeys.some((one) => one.holds === holds && carries(name, one.mark));
    // A journey may fail while others still build a part of it. After that it has
    // to work, also when it already failed on main.
    const isKnown = (name: string) =>
      isOf(name, false) || (before.names.includes(name) && !isOf(name, true));
    const seen = now.runs.reduce<string[]>(both, []);
    const known = seen.filter(isKnown);
    const rest = seen.filter((name) => !isKnown(name));
    // One run without a failure of its own is needed. That each run failed for
    // something else does not show that the work is right.
    if (now.runs.some((names) => names.every(isKnown)))
      return good(testRun(asked, "passed", { known, unreliable: rest }));
    const always = rest.filter((name) => now.names.includes(name));
    const wrong = always.length ? always : rest;
    let happened = wrong.length
      ? `These tests fail: ${listed(wrong)}.`
      : now.happened;
    if (!now.runs.length && before.outcome === "failed")
      happened +=
        " The main branch already failed as well, and the output names no tests.";
    const run = testRun(asked, "failed", {
      known,
      unreliable: rest.filter((name) => !wrong.includes(name)),
      failure: failure("Tests", "Every test passes.", happened, now.log),
    });
    return { run, wrong, ...shown };
  };

  /**
   * The base of a new product. Nobody said how it starts and is tested, so code
   * finds it out from the files, as for code that a person connects. It has to
   * open or run, and its tests have to pass. Nothing excuses a failure, because
   * nothing was there before. It gets an AGENTS.md from what the files say.
   */
  const judgeBase = async (given: Asked): Promise<TestRun> => {
    const { own } = given;
    const built = testRun(given, "passed").commit;
    const { run, missing, rules, languages } = await detect(
      {
        paths: await git.paths(own.id, built),
        read: (path) => git.read(own.id, built, path),
      },
      await readComputer(env, data),
    );
    const asked = rules
      ? at(
          given,
          await git.withFile(
            own.id,
            built,
            "AGENTS.md",
            rules,
            "Add rules for agents\n",
          ),
        )
      : given;
    const found = { recipe: run, languages };
    const wrong = (check: string, expected: string, happened: string) =>
      testRun(asked, "failed", {
        ...found,
        failure: failure(check, expected, happened),
      });
    if (missing.length)
      throw new NeedsPerson(
        `${missing.map((one) => one.name).join(" and ")} is not on this computer, and the product needs it.`,
      );
    if (run.database?.kind === "postgres" && !(await hasDocker(env)))
      throw new NeedsPerson(noDocker);
    const { kind, start, test, install, build, settings, database } = run;
    if (kind === "tests_only" || !start)
      return wrong(
        "Start",
        "It opens or runs with one command.",
        "Nothing in the files says how to start it. Use the usual place of this technology, such as “bin” or a script of a known framework in package.json, a main package in Go, or src/main.rs in Rust.",
      );
    if (!test)
      return wrong(
        "Tests",
        "One command runs the tests.",
        "Nothing in the files says how to test it, or there is no test yet.",
      );
    const settled = await settle(
      {
        ...asked,
        own: {
          ...own,
          commands: {
            start,
            test,
            ...(install ? { install } : {}),
            ...(build ? { build } : {}),
          },
        },
        material: {
          ...asked.material,
          recipe: {
            parts: [
              {
                repositoryId: own.id,
                kind,
                start,
                tests: test,
                settings,
                ...(install ? { install } : {}),
                ...(database ? { database } : {}),
              },
            ],
          },
        },
      },
      testRun(asked, "passed").commit,
    );
    if (settled.outcome !== "passed")
      return testRun(asked, "failed", {
        ...found,
        failure: failure(
          "Start and tests",
          "It opens or runs, and every test passes.",
          settled.names.length
            ? `These tests fail: ${listed(settled.names)}.`
            : settled.happened || "The tests did not run.",
          settled.log,
        ),
      });
    const sent = settled.pictures
      ? await sendPictures(asked, settled.pictures)
      : [];
    return testRun(asked, "passed", {
      ...found,
      unreliable: settled.unreliable,
      ...(settled.end ? { log: settled.end } : {}),
      ...(sent.length ? { pictures: sent } : {}),
    });
  };

  const missing = (asked: Asked) =>
    testRun(asked, "failed", {
      failure: failure(
        "New tests",
        "A new test, or a reason why none makes sense.",
        "Neither was handed in.",
      ),
    });

  /**
   * Proves that the tests written for a change fail without it. With
   * `testsOnly` the commit is nothing but the start and the tests.
   */
  const newTests = async (
    asked: Asked & { newTests: NewTest[]; testsOnly?: boolean },
  ): Promise<TestRun> => {
    const { own, dir, testsOnly } = asked;
    // Asked for a change, the ticket has code already, and it is that code
    // which lacks what the test wants.
    const base = asked.tried ?? asked.base;
    const commit = testRun(asked, "passed").commit;
    if (!asked.newTests.length) return missing(asked);
    const files = asked.newTests.map((one) => one.file.replace(/^(\.\/)+/, ""));
    const changed = new Set(
      (await git.changes(own.id, base, commit))
        .filter((one) => one.how !== "deleted")
        .map((one) => one.path),
    );
    const wrong = files.filter((file) => !changed.has(file));
    if (wrong.length)
      return testRun(asked, "failed", {
        failure: failure(
          "New tests",
          "Each new test is a file of the repository that this change adds or changes.",
          `Not changed, or not in the repository: ${listed(wrong)}.`,
        ),
      });
    let without = commit;
    if (!testsOnly) {
      await mkdir(dir, { recursive: true, mode: 0o700 });
      without = await git.overlay(
        own.id,
        base,
        commit,
        files,
        join(dir, "overlay.index"),
      );
    }
    let ran = await once(at(asked, without));
    // An install can fail because a registry was away.
    for (let i = 0; i < 2 && ran.outcome === "failed" && ran.installs; i++) {
      asked.signal.throwIfAborted();
      ran = await once(at(asked, without));
    }
    asked.signal.throwIfAborted();
    const before = (happened: string, log = "") =>
      testRun(asked, "failed", {
        failure: failure(
          "New tests fail before the change",
          "They fail without the change, for the reason they name.",
          happened,
          log,
        ),
      });
    if (ran.outcome === "passed") {
      const more = [...changed].filter((file) => !files.includes(file));
      return before(
        testsOnly && more.length
          ? `They already pass, because this step also changed ${listed(more)} in ${own.name}. It writes only tests: take the rest back, it is built after them.`
          : "They already pass without it.",
      );
    }
    if (ran.outcome === "failed") {
      const output = plain(ran.log);
      if (ran.names.length) {
        // Another test that already failed says nothing about the new ones.
        const { names } = await settle(asked, base);
        if (ran.names.every((name) => names.includes(name)))
          return before(
            "They already pass without it. Only tests fail that failed before.",
            output,
          );
      }
      const words = asked.newTests
        .map((one) => one.failsWith)
        .filter((one) => !says(output, one));
      if (words.length)
        return before(
          `They failed for another reason than ${words.map((one) => `“${one}”`).join(", ")}.`,
          output,
        );
      if (!testsOnly) return judge(asked);
      const unnamed = (asked.material.journeys ?? [])
        .filter(
          ({ writes, mark }) =>
            writes && !ran.names.some((name) => carries(name, mark)),
        )
        .map((one) => `“${one.mark}”`);
      if (unnamed.length)
        return testRun(asked, "failed", {
          failure: failure(
            "Tests of the journeys",
            "One test for each journey, with its mark in the name. It fails now.",
            `No failing test has this in its name: ${listed(unnamed)}.`,
            output,
          ),
        });
      const end = endOf(ran.log);
      return testRun(asked, "passed", end ? { log: end } : {});
    }
    // There is nothing that could run them.
    if (!testsOnly) return judge(asked);
    return testRun(asked, "not_run", {
      reason: ran.outcome === "nothing" ? nothing : noTestCommand,
    });
  };

  type Work = Pick<Proving, "starts"> & {
    repositoryId: string;
    commit: string;
  };
  /** All that is needed to test a commit of a job. */
  const askedFor = async (
    from: { jobId: string; token: string; delivery?: number },
    work: Work,
    dir: string,
    signal: AbortSignal,
  ): Promise<Asked> => {
    const material = await server.material(from.jobId, from.token, {
      tools: [],
    });
    const own = material.repositories.find((r) => r.id === work.repositoryId);
    if (!own) throw new Error("The app does not have this repository.");
    const startOf = async (id: string) => {
      const source = await repository(id);
      const start = work.starts.find((s) => s.repositoryId === id)?.commit;
      return start ? git.start(source, [start]) : git.main(source);
    };
    const all: Tested[] = [];
    const changed = [own.id];
    let base = "";
    for (const one of material.repositories) {
      const start = await startOf(one.id);
      if (one.id === own.id) base = start;
      else if (start !== (await git.main(await repository(one.id))))
        changed.push(one.id);
      all.push({
        repository: one,
        commit: one.id === own.id ? work.commit : start,
      });
    }
    const seen = material.tried?.find((one) => one.repositoryId === own.id);
    const tried = seen
      ? { tried: await git.start(await repository(own.id), [seen.commit]) }
      : {};
    const { jobId, token, delivery } = from;
    const sender = delivery ? { sender: { jobId, token, delivery } } : {};
    return {
      dir,
      material,
      own,
      all,
      changed,
      base,
      signal,
      ...tried,
      ...sender,
    };
  };

  /** What the runner saw of the work of a job, on the commit it hands in. */
  const prove = async (
    from: { jobId: string; token: string; delivery?: number },
    work: Proving & Work,
    dir: string,
    signal: AbortSignal,
  ): Promise<TestRun[]> => {
    const asked = await askedFor(from, work, dir, signal);
    if (asked.material.base && work.stage === "build")
      return [await judgeBase(asked)];
    if (work.byHand) return [await judge(asked)];
    const { material } = asked;
    const written = work.newTests ?? [];
    let result: TestRun;
    if (work.stage === "tests")
      result = await newTests({ ...asked, newTests: written, testsOnly: true });
    else if (!material.needsTest) result = await judge(asked);
    else if (written.length)
      result = await newTests({ ...asked, newTests: written });
    else result = work.noTest ? await judge(asked) : missing(asked);
    if (result.failure && work.putBack?.length)
      result.failure.happened += ` The agent changed tests that were written before the code: ${listed(work.putBack)}. This was put back.`;
    return [result];
  };

  /** What a finished build takes away from those that call it, in sentences. */
  const breaks = async (
    from: { jobId: string; token: string; delivery?: number },
    work: Work,
    dir: string,
    signal: AbortSignal,
  ): Promise<string[]> => {
    const { material, all, base } = await askedFor(from, work, dir, signal);
    const found = await findBreaks({
      git,
      agreements: material.agreements,
      own: { id: work.repositoryId, base, commit: work.commit },
      others: all.map((one) => ({ id: one.repository.id, commit: one.commit })),
    });
    return found.map((one) =>
      saysBreak(
        one,
        all.find((a) => a.repository.id === one.repositoryId)?.repository
          .name ?? "Another repository",
      ),
    );
  };

  /**
   * Runs the tests of a commit again, because a person asked for it, and
   * compares with main as it is now.
   */
  const again = async (
    from: Sender,
    work: Work,
    dir: string,
    signal: AbortSignal,
  ): Promise<TestRun> => {
    const asked = await askedFor(from, work, dir, signal);
    const base = await git.main(await repository(work.repositoryId));
    return judge({ ...asked, base, fresh: work.commit });
  };

  return {
    judge,
    newTests,
    prove,
    breaks,
    again,
    /** Tests what a person has in their folder, for them to see. */
    async tryOut(
      from: { jobId: string; token: string },
      work: Work,
      dir: string,
      signal: AbortSignal,
    ): Promise<ByHandTests> {
      const asked = await askedFor(from, work, dir, signal);
      const { run, wrong } = await compare(asked);
      if (run.outcome === "not_run")
        return {
          outcome: "none",
          ...(run.reason ? { happened: run.reason } : {}),
        };
      if (run.outcome === "passed") return { outcome: "passed" };
      return {
        outcome: "failed",
        failed: wrong.slice(0, 200),
        ...(run.failure ? { happened: run.failure.happened } : {}),
      };
    },
    /** Ends what a killed runner left of its tests. */
    endLeft: () => appsWith([]).endLeft(),
  };
}

export type Prove = ReturnType<typeof createProof>["prove"];
export type Breaks = ReturnType<typeof createProof>["breaks"];
export type Again = ReturnType<typeof createProof>["again"];
export type TryOut = ReturnType<typeof createProof>["tryOut"];
