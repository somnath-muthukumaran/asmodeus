// Lets a person work in the place of an agent: gives them a folder with what was
// saved, tells the server what they change, and saves it when they hand back.
// What a person wrote is never overwritten, and never deleted before it is saved.
import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, rename, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import type {
  ByHand,
  ByHandReport,
  Job,
  JobsByHand,
} from "@asmodeus/contracts";
import { type Git, handRef, itemBranch, jobBranch } from "../../jobs/git.ts";
import type { TryOut } from "../../jobs/proof.ts";
import { Away, type ServerClient } from "../../jobs/server.ts";
import { replace } from "../../jobs/state.ts";
import { folderName, type Repository } from "../../jobs/worker.ts";
import { cover } from "../../sandbox/secrets.ts";
import { openIn } from "./open.ts";

type Given = JobsByHand["jobs"][number];

/** What must not be forgotten about a folder. Only this person can read it. */
interface Kept {
  /** Which taking over it belongs to. */
  since: string;
  /** How many of the wishes to open it were carried out. */
  opens: number;
  /** Lets the tests ask for what the app has. */
  token?: string;
  repositoryId: string;
  /** What the person began with. */
  base: string;
  /** What was saved of their work. */
  saved?: string;
  /** The files that the server knows of. */
  told?: string;
}

const day = 24 * 60 * 60_000;
/** How long a folder stays after its work was saved. */
const keptFor = 7 * day;

const reasonOf = (error: unknown) =>
  cover(error instanceof Error ? error.message : String(error)).slice(0, 900) ||
  "Unknown.";
/** A name with a dot could be an app for the Finder. */
const nameOf = (source: Repository) =>
  folderName(source.name).replaceAll(".", "-");

export function createTakeover(options: {
  data: string;
  /** The name of this computer. */
  computer: string;
  server: Pick<ServerClient, "byHand" | "reportByHand">;
  git: Git;
  repository(id: string): Promise<Repository>;
  tryOut: TryOut;
  open?: (where: ByHand["where"], folder: string) => Promise<void>;
  log?: (text: string) => void;
  /** How often to ask the server and to look into the folders. */
  every?: number;
  /** For tests: called between any two steps. */
  at?: (step: string) => void;
}) {
  const { computer, server, git, repository, tryOut } = options;
  const { open = openIn, log = () => {}, every = 2000 } = options;
  const at = options.at ?? (() => {});
  const all = join(options.data, "by-hand");
  /** The tests that run now, by job. */
  const testing = new Map<string, { abort: AbortController; over: unknown }>();
  /** Failures that were told already, so that each is told once. */
  const failed = new Map<string, string>();

  const dirOf = (job: Job) => join(all, `${job.id}-${job.delivery}`);
  const read = async (dir: string): Promise<Kept | undefined> => {
    const text = await readFile(join(dir, "kept.json"), "utf8").catch(
      (error) => {
        if (error.code === "ENOENT") return undefined;
        throw error;
      },
    );
    return text === undefined ? undefined : JSON.parse(text);
  };
  const write = (dir: string, kept: Kept) =>
    replace(join(dir, "kept.json"), JSON.stringify(kept));

  /** The folder of the person. One that is there is used as it is. */
  const prepare = async ({ job, stageRun }: Given, source: Repository) => {
    const dir = dirOf(job);
    const folder = join(dir, nameOf(source));
    const since = job.byHand?.since as string;
    const before = await read(dir);
    const gone = before?.since === since && !existsSync(folder);
    if (before?.since === since && !gone) return { dir, folder, kept: before };
    const start = job.startCommits.find((s) => s.repositoryId === source.id);
    let base = await git.start(source, [
      jobBranch(job.id),
      itemBranch(stageRun.itemId),
      start?.commit,
    ]);
    if (job.joins) {
      await git.start(source, [job.joins]);
      base = await git.withMain(source.id, base, job.joins);
    }
    const kept: Kept = {
      since,
      opens: 0,
      repositoryId: source.id,
      base,
      ...(gone ? { opens: before.opens } : {}),
      ...(gone && before.token ? { token: before.token } : {}),
    };
    await mkdir(dir, { recursive: true, mode: 0o700 });
    if (!existsSync(folder)) {
      // Whole or not at all: a half one would look as if files were deleted.
      const next = join(dir, "next");
      await rm(next, { recursive: true, force: true });
      await git.checkOut(source.id, base, next, join(dir, "index"));
      at("hand: files written");
      await rename(next, folder);
      at("hand: folder there");
    }
    await write(dir, kept);
    // Never handed back as if the person had deleted every file.
    if (gone)
      throw new Error(
        `The folder was deleted. It was made again as it was before: ${folder}`,
      );
    return { dir, folder, kept };
  };

  const handle = async (given: Given) => {
    const { job, stageRun } = given;
    const hand = job.byHand as ByHand;
    // The agent has not saved its work yet.
    if (hand.state === "stopping" && !job.brokeOff) return;
    if (hand.state === "waits_for_yes" || !job.repositoryId) return;
    const source = await repository(job.repositoryId);
    const { dir, folder, kept } = await prepare(given, source);
    const report = async (body: ByHandReport) => {
      const { token } = await server.reportByHand(job.id, body);
      if (token) kept.token = token;
    };
    const stopTests = () => testing.get(job.id)?.abort.abort();

    if (hand.opens > kept.opens) {
      const problem = await open(hand.where, folder).then(
        () => undefined,
        reasonOf,
      );
      await report({ opened: hand.opens, ...(problem ? { problem } : {}) });
      at("hand: open told");
      kept.opens = hand.opens;
      await write(dir, kept);
      if (hand.state === "stopping") return;
    }

    const look = () =>
      git.look({ source, folder, index: join(dir, "index"), base: kept.base });
    const filesOf = (seen: Awaited<ReturnType<typeof look>>) =>
      seen.files.slice(0, 5000).map((one) => ({ ...one, outside: false }));
    const seen = await look();
    const news = seen.tree !== kept.told;

    if (hand.state === "open") {
      if (news && (kept.told || seen.files.length)) {
        stopTests();
        await report({ files: filesOf(seen) });
        at("hand: files told");
        kept.told = seen.tree;
        await write(dir, kept);
      }
      if (hand.tests?.outcome !== "wanted" || testing.has(job.id)) return;
      if (!kept.token) return;
      const from = { jobId: job.id, token: kept.token };
      const commit = await git.commit(
        source.id,
        seen.tree,
        kept.base,
        "Try out the work of a person\n",
      );
      const abort = new AbortController();
      const work = {
        repositoryId: source.id,
        commit,
        starts: job.startCommits,
      };
      const place = join(options.data, "work", `by-hand-${job.id}`);
      const over = tryOut(from, work, place, abort.signal)
        .catch((error) => ({
          outcome: "failed" as const,
          happened: `The tests could not run: ${reasonOf(error)}`,
        }))
        .then(async (tests) => {
          if (!abort.signal.aborted)
            await server.reportByHand(job.id, { tests });
        })
        .catch((error) => log(reasonOf(error)))
        .finally(async () => {
          await rm(place, { recursive: true, force: true }).catch(() => {});
          testing.delete(job.id);
        });
      testing.set(job.id, { abort, over });
      return;
    }

    // It is handed back.
    stopTests();
    const files = filesOf(seen);
    const sorry = (problem: string) => report({ files, problem });
    if (seen.nested.length)
      return sorry(
        `“${seen.nested[0]}” is a repository of its own, so it cannot be saved. Take the folder “.git” out of it.`,
      );
    if (hand.next === "finished" && news && (kept.told || files.length))
      return sorry("The files changed after the tests. Run them again.");
    const branch = jobBranch(job.id);
    const now = await git.find(source.id, branch);
    if (now && now !== kept.base && now !== kept.saved)
      return sorry("Something else was saved for this task in between.");
    const saved = await git.commit(
      source.id,
      seen.tree,
      now ?? kept.base,
      `Save the work of a person\n\nJob: ${job.id}\nDelivery: ${job.delivery}\n`,
    );
    // Known before the branch moves, so that a kill in between changes nothing.
    kept.saved = saved;
    kept.told = seen.tree;
    await write(dir, kept);
    at("hand: save known");
    if (saved !== now) await git.move(source.id, branch, saved, now);
    at("hand: branch moved");
    if (files.length)
      await git.move(source.id, handRef(stageRun.itemId), saved);
    await report({ files, saved: true });
    at("hand: given back");
  };

  /** Takes away the folders whose work was saved long ago, and nothing else. */
  const tidy = async (used: Set<string>) => {
    for (const name of await readdir(all).catch(() => [])) {
      const dir = join(all, name);
      if (used.has(dir)) continue;
      const kept = await read(dir).catch(() => undefined);
      if (!kept?.saved) continue;
      const { mtimeMs } = await stat(join(dir, "kept.json"));
      if (Date.now() - mtimeMs < keptFor) continue;
      const source = await repository(kept.repositoryId);
      const { files, nested } = await git.look({
        source,
        folder: join(dir, nameOf(source)),
        index: join(dir, "index"),
        base: kept.saved,
      });
      if (!files.length && !nested.length)
        await rm(dir, { recursive: true, force: true });
    }
  };

  let tidied = 0;
  const pass = async () => {
    const jobs = await server.byHand(computer);
    const ids = new Set(jobs.map((one) => one.job.id));
    for (const [id, one] of testing) if (!ids.has(id)) one.abort.abort();
    for (const given of jobs) {
      const { id } = given.job;
      try {
        await handle(given);
        failed.delete(id);
      } catch (error) {
        // Without the server it is tried again.
        if (error instanceof Away) continue;
        const problem = reasonOf(error);
        log(`A task that a person has: ${problem}`);
        if (failed.get(id) === problem) continue;
        await server.reportByHand(id, { problem }).then(
          () => failed.set(id, problem),
          () => {},
        );
      }
    }
    if (Date.now() - tidied > day) {
      tidied = Date.now();
      await tidy(new Set(jobs.map((one) => dirOf(one.job))));
    }
  };

  let closing = false;
  let rouse = () => {};
  const loop = (async () => {
    while (!closing) {
      await pass().catch((error) => log(reasonOf(error)));
      if (closing) break;
      await new Promise<void>((done) => {
        const timer = setTimeout(done, every);
        rouse = () => {
          clearTimeout(timer);
          done();
        };
      });
    }
  })();

  return {
    async close() {
      closing = true;
      rouse();
      await loop;
      const all = [...testing.values()];
      for (const one of all) one.abort.abort();
      await Promise.all(all.map((one) => one.over));
    },
  };
}
