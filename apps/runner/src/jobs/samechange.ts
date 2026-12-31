// The same change in many places. Code finds the places, runs the script of an
// exact change, and compares what was changed with the list. No model does any
// of it.
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type {
  CheckResult,
  JobDelivery,
  JobMaterial,
  Repository as Known,
  LeftOut,
  SearchFor,
} from "@asmodeus/contracts";
import { createLog } from "../app/log.ts";
import { within } from "../app/run.ts";
import { createProgramSpace } from "../sandbox/program.ts";
import { protects, ruleFiles } from "../sandbox/protected.ts";
import { cover } from "../sandbox/secrets.ts";
import type { Git, Source } from "./git.ts";
import type { Result } from "./state.ts";

/** The places that a job is measured by. On the disk before the agent starts. */
export interface PlaceList {
  search: SearchFor;
  /** What code found when the work was planned. */
  files: string[];
  /** Changed once, by a job of their own. */
  shared: string[];
  /** What was named before. */
  leftOut: LeftOut[];
  /** The only files that this job may change. Then nothing else is looked at. */
  only?: string[];
}

export const everyPlace = "Every place";
export const nothingLeft = "The old way is gone";
export const scriptRuns = "The script";
const mostPlaces = 20_000;

const named = (files: string[]) =>
  files.length > 20
    ? `${files.slice(0, 20).join(", ")} and ${files.length - 20} more`
    : files.join(", ");

const failed = (
  check: string,
  expected: string,
  happened: string,
): CheckResult => ({
  check,
  outcome: "failed",
  failure: { check, expected, happened: cover(happened), log: "", tried: [] },
});

/** Files that no agent may change, so they are never a place. */
const closedIn = (source: Pick<Source, "protectedFiles">) =>
  protects([...source.protectedFiles, ...ruleFiles]);

/** Where the work left main. */
export async function branchPoint(git: Git, source: Source, commit: string) {
  const main = await git.main(source);
  return (await git.base(source.id, main, commit)) ?? main;
}

/** Every file that a search finds in a commit, and those that stay closed. */
export async function findPlaces(
  git: Git,
  source: Pick<Source, "id" | "protectedFiles">,
  commit: string,
  search: SearchFor,
) {
  const isClosed = closedIn(source);
  const found = await git.matching(source.id, commit, search);
  return {
    files: found.filter((one) => !isClosed(one)),
    closed: found.filter(isClosed),
  };
}

/**
 * Compares a commit, or the tree of a folder, with the list: each place is
 * changed or named with a reason.
 */
export async function comparePlaces(
  git: Git,
  source: Source,
  list: PlaceList,
  at: { base: string; now: string },
  said: LeftOut[] = [],
): Promise<{ leftOut: LeftOut[]; checks: CheckResult[] }> {
  const { id } = source;
  const { search, only } = list;
  const shared = new Set(list.shared);
  const changed = new Set(
    (await git.changes(id, at.base, at.now)).map((one) => one.path),
  );
  const there = new Set(await git.paths(id, at.base));
  // Main may have brought in more places since the list was made.
  const found = only
    ? []
    : (await findPlaces(git, source, at.base, search)).files;
  const all = [...new Set([...list.files, ...found])].filter(
    (one) => there.has(one) && !shared.has(one),
  );
  const reasons = new Map(
    [...said, ...list.leftOut]
      .reverse()
      .map((one) => [one.file.replace(/^(\.\/)+/, ""), one.reason]),
  );
  const leftOut = all.flatMap((file) => {
    const reason = changed.has(file) ? undefined : reasons.get(file);
    return reason ? [{ file, reason }] : [];
  });
  const left = new Set(leftOut.map((one) => one.file));
  const missing = all.filter((one) => !changed.has(one) && !left.has(one));
  const checks: CheckResult[] = [];
  if (missing.length)
    checks.push(
      failed(
        everyPlace,
        "Every place is changed, or named in “leftOut” with a reason.",
        `Not changed, and no reason: ${named(missing)}.`,
      ),
    );
  if (search.gone && search.contains) {
    const mine = new Set(all);
    const still = (await findPlaces(git, source, at.now, search)).files.filter(
      (one) => !left.has(one) && (!only || mine.has(one)),
    );
    // What is not changed at all was said already.
    const half = still.filter((one) => !missing.includes(one));
    if (half.length)
      checks.push(
        failed(
          nothingLeft,
          `Nothing fits “${search.contains}” any more.`,
          `It is still in: ${named(half)}.`,
        ),
      );
  }
  return { leftOut, checks };
}

/** The list of the own repository of a job, if it has one. */
export function listOf(
  material: JobMaterial,
  repositoryId: string | undefined,
): PlaceList | undefined {
  const { batch, scripts } = material;
  const place = batch?.places.find((p) => p.repositoryId === repositoryId);
  if (place) {
    const { search, files, shared, leftOut } = place;
    return {
      search,
      files,
      shared,
      leftOut,
      ...(batch?.files ? { only: batch.files } : {}),
    };
  }
  const before = scripts?.find((one) => one.repositoryId === repositoryId);
  return (
    before && {
      search: before.script.search,
      files: [],
      shared: [],
      leftOut: before.leftOut,
    }
  );
}

interface Around {
  /** The data folder of the runner. */
  data: string;
  /** A folder of this delivery. */
  dir: string;
  /** Where the agent worked. */
  folder: string;
  toolchains: string[];
}

/** One run of a script in a closed space, with no way out at all. */
async function runScript(
  { data, folder, toolchains }: Around,
  text: string,
  files: string[],
  limit: number,
) {
  // Below the folder of apps, where a runner that was killed is cleaned up.
  const all = join(await realpath(data), "apps");
  await mkdir(all, { recursive: true, mode: 0o700 });
  const own = await mkdtemp(join(all, "r-"));
  const dir = join(own, "spaces", "0");
  const given = join(own, "script");
  await mkdir(dir, { recursive: true });
  await mkdir(join(own, "tmp"));
  await mkdir(given);
  await writeFile(join(given, "change.mjs"), text);
  await writeFile(
    join(given, "files.txt"),
    files.map((f) => `${f}\n`).join(""),
  );
  const space = await createProgramSpace({
    dir,
    tmp: join(own, "tmp"),
    writable: [],
    readOnly: [given],
    toolchains,
    ports: [],
    folder,
  });
  const at = await realpath(given);
  try {
    const child = await space.start(
      `node "$CHANGE/change.mjs" < "$CHANGE/files.txt"`,
      { CHANGE: at },
    );
    const program = createLog(cover).follow("script", child);
    const code = await within(program.ended, limit);
    await space.end();
    if (code === 0) return undefined;
    const said = program.output().trim().slice(-2000);
    return code === undefined
      ? `The script did not end within ${limit / 1000} seconds.`
      : `The script ended with code ${code}.${said ? `\n${said}` : ""}`;
  } finally {
    await space.end();
    await rm(own, { recursive: true, force: true }).catch(() => {});
  }
}

/**
 * Looks at what an agent hands in while it can still correct it. The second
 * time, what is wrong goes on as a check that failed.
 */
export function judging(options: {
  git: Git;
  given: JobDelivery;
  material: JobMaterial;
  around: Around;
  limit?: number;
}) {
  const { git, given, material, around } = options;
  const { job, stageRun } = given;
  const sourceOf = (id: string) => {
    const one = material.repositories.find((r: Known) => r.id === id);
    if (!one) throw new Error("The app does not have this repository.");
    return one;
  };
  type Done = Extract<Result, { kind: "done" }>;
  type Judged = { result: Result } | { problem: string };

  const plan = async (result: Done, last: boolean): Promise<Judged> => {
    const places: NonNullable<Done["places"]> = [];
    const wrong: string[] = [];
    const open = [...result.handover.open];
    for (const { repositoryId, search } of result.batch ?? []) {
      const known = material.repositories.find((r) => r.id === repositoryId);
      const start = job.startCommits.find(
        (s) => s.repositoryId === repositoryId,
      );
      if (!known || !start) {
        wrong.push(`“${repositoryId}” is not the id of a repository.`);
        continue;
      }
      const found = await git
        .start(known, [start.commit])
        .then((commit) => findPlaces(git, known, commit, search))
        .catch((error) => {
          wrong.push(
            `The search in “${known.name}” cannot be read: ${cover(String(error?.message ?? error))}`,
          );
          return undefined;
        });
      if (!found) continue;
      if (!found.files.length)
        wrong.push(`The search in “${known.name}” finds no file.`);
      if (found.files.length > mostPlaces)
        wrong.push(
          `The search in “${known.name}” finds more than ${mostPlaces} files. Split the change.`,
        );
      else places.push({ repositoryId, files: found.files });
      if (found.closed.length)
        open.push(
          `Only a person may change these places in ${known.name}: ${named(found.closed)}.`,
        );
    }
    if (wrong.length && !last) return { problem: wrong.join(" ") };
    return {
      result: {
        ...result,
        places,
        handover: { ...result.handover, open },
      },
    };
  };

  const build = async (result: Done, last: boolean): Promise<Judged> => {
    const source = sourceOf(job.repositoryId as string);
    const { id } = source;
    const { script } = result;
    const known = listOf(material, id);
    const list = script
      ? {
          search: script.search,
          files: [],
          shared: [],
          leftOut: known?.leftOut ?? [],
        }
      : known;
    if (!list) return { result };
    const start = await git.start(source, [
      `refs/heads/job/${job.id}`,
      `refs/heads/work/${stageRun.itemId}`,
      job.startCommits.find((s) => s.repositoryId === id)?.commit,
    ]);
    const base = await branchPoint(git, source, start);
    const now = () =>
      git.snapshot(id, start, around.folder, join(around.dir, "look.index"));
    const no = (happened: string): Judged =>
      last
        ? {
            result: {
              ...result,
              checks: [
                ...result.checks,
                failed(
                  scriptRuns,
                  "It changes every place that it is given, and nothing when it runs again.",
                  happened,
                ),
              ],
            },
          }
        : { problem: happened };
    if (script) {
      let files: string[];
      try {
        ({ files } = await findPlaces(git, source, base, script.search));
      } catch (error) {
        return no(
          `The search cannot be read: ${cover(String((error as Error).message))}`,
        );
      }
      if (!files.length) return no("The search finds no file.");
      if (files.length > mostPlaces)
        return no(`The search finds more than ${mostPlaces} files.`);
      const limit = options.limit ?? 600_000;
      const before = await now();
      const first = await runScript(around, script.text, files, limit);
      if (first) return no(first);
      const after = await now();
      const own = new Set(files);
      const more = (await git.changes(id, before, after))
        .map((one) => one.path)
        .filter((one) => !own.has(one));
      if (more.length)
        return no(
          `The script changed files that it was not given: ${named(more)}.`,
        );
      const second = await runScript(around, script.text, files, limit);
      if (second) return no(`When it runs again: ${second}`);
      const twice = await git.changes(id, after, await now());
      if (twice.length)
        return no(
          `When the script runs again, it changes something again: ${named(twice.map((one) => one.path))}.`,
        );
    }
    const { checks } = await comparePlaces(
      git,
      source,
      list,
      { base, now: await now() },
      result.leftOut,
    );
    // The hand-in is compared once more, on what is saved.
    if (!checks.length || last) return { result };
    return {
      problem: checks
        .map((one) => `${one.failure?.expected} ${one.failure?.happened}`)
        .join(" "),
    };
  };

  return async (result: Result, last: boolean): Promise<Judged> => {
    if (result.kind !== "done") return { result };
    if (stageRun.stage === "plan" && result.batch) return plan(result, last);
    if (stageRun.stage === "build" && job.repositoryId)
      return build(result, last);
    return { result };
  };
}

export type Judge = ReturnType<typeof judging>;
