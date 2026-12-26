// Brings a ticket into main, or takes it back: makes the commit that main shall
// get, tests it in fresh folders, and moves main only if it is still where it
// was. Code does all of it, no agent.
import { mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import type {
  CheckResult,
  JobDelivery,
  JobMaterial,
  Repository as Known,
} from "@asmodeus/contracts";
import { createLog } from "../app/log.ts";
import { createApps, DidNotStart, type Limits, within } from "../app/run.ts";
import { givePorts } from "../sandbox/ports.ts";
import { createProgramSpace, endGroup } from "../sandbox/program.ts";
import { cover } from "../sandbox/secrets.ts";
import type { Git } from "./git.ts";
import type { ServerClient } from "./server.ts";
import type { Result } from "./state.ts";
import { folderName, type Merging, type Repository } from "./worker.ts";

type Commands = Known["commands"];

const nothing = "Nothing was tested: no commands are set.";
/** How often a merge begins again because main has moved. */
const tries = 5;

const failed = (
  check: string,
  expected: string,
  happened: string,
  log: string,
): CheckResult => ({
  check,
  outcome: "failed",
  failure: {
    check,
    expected,
    happened,
    log: cover(log).slice(-4000),
    tried: [],
  },
});
const testsFailed = (happened: string, log: string) =>
  failed(
    "Tests on main",
    "Every command and test ends without an error.",
    happened,
    log,
  );

export function createMerge(options: {
  data: string;
  env: NodeJS.ProcessEnv;
  server: ServerClient;
  git: Git;
  repository(id: string): Promise<Repository>;
  /** Folders of the languages that the commands need. */
  toolchains?: (material: JobMaterial) => Promise<string[]>;
  limits?: Partial<Limits>;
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
   * reached while it installs. Undefined when there is nothing to run.
   */
  const run = async (
    folder: string,
    beside: string[],
    commands: Commands,
    toolchains: string[],
    signal: AbortSignal,
  ): Promise<{ failed?: CheckResult } | undefined> => {
    const { install, build, test } = commands;
    if (!install && !build && !test) return undefined;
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
        if (code !== 0)
          return {
            failed: testsFailed(
              code === undefined
                ? `“${command}” did not finish within ${limit / 1000} seconds.`
                : `“${command}” ended with code ${code}.`,
              program.output(),
            ),
          };
      }
      return {};
    } finally {
      signal.removeEventListener("abort", halt);
      await space.end();
      ports.giveBack();
      await rm(own, { recursive: true, force: true }).catch(() => {});
    }
  };

  /**
   * Tests the repository of the job at its new commit, with the others at theirs.
   * `ran` is false when there was nothing to run.
   */
  const test = async (
    dir: string,
    own: Known,
    all: { repository: Known; commit: string }[],
    material: JobMaterial,
    signal: AbortSignal,
  ): Promise<{ ran: boolean; failed?: CheckResult }> => {
    const { recipe } = material;
    const toolchains = await toolchainsFor(material);
    const apps = appsWith(toolchains);
    await mkdir(dir, { recursive: true, mode: 0o700 });
    // Fresh each time. Their names are those of the repositories.
    const at = await mkdtemp(join(dir, "test-"));
    const folders: Record<string, string> = {};
    for (const { repository, commit } of all) {
      let name = folderName(repository.name);
      while (Object.values(folders).includes(join(at, name))) name += "-2";
      folders[repository.id] = join(at, name);
      await git.checkOut(
        repository.id,
        commit,
        join(at, name),
        join(at, `${repository.id}.index`),
      );
    }
    const folder = folders[own.id] as string;
    const beside = Object.values(folders).filter((one) => one !== folder);
    const tested = recipe?.parts.some(
      (p) => p.repositoryId === own.id && p.tests,
    );
    let ran = false;
    let running: Awaited<ReturnType<typeof apps.open>> | undefined;
    try {
      if (recipe) {
        ran = true;
        running = await apps.open({ recipe, folders, signal });
        for (const part of running.parts())
          if (part.code)
            return {
              ran,
              failed: testsFailed(
                "A part of the app ended with an error.",
                part.output ?? running.log(),
              ),
            };
        const broken = (await running.tests()).find((one) => one.code !== 0);
        signal.throwIfAborted();
        if (broken)
          return {
            ran,
            failed: testsFailed(
              `The tests of ${all.find((a) => a.repository.id === broken.repositoryId)?.repository.name} ended with code ${broken.code}.`,
              broken.output,
            ),
          };
      }
      if (tested) return { ran };
      const found = await run(folder, beside, own.commands, toolchains, signal);
      return { ran: ran || !!found, ...found };
    } catch (error) {
      signal.throwIfAborted();
      if (!(error instanceof DidNotStart)) throw error;
      return {
        ran,
        failed: testsFailed(
          (error.message.split("\n")[0] as string).replace(
            error.part,
            all.find((a) => a.repository.id === error.part)?.repository.name ??
              error.part,
          ),
          error.lines.join("\n"),
        ),
      };
    } finally {
      await running?.stop();
    }
  };

  const merge = async (
    given: JobDelivery,
    dir: string,
    merging: Merging,
  ): Promise<Result> => {
    const { job, token } = given;
    const { signal } = merging;
    const material = await server.material(job.id, token, { tools: [] });
    const { merge: work, ticket } = material;
    const own = material.repositories.find((r) => r.id === job.repositoryId);
    if (!work || !ticket || !own) throw new Error("There is nothing to merge.");
    const source = await repository(own.id);

    // All repositories are here before anything happens.
    const others: { repository: Known; commit: string }[] = [];
    for (const one of material.repositories) {
      const start = job.startCommits.find((s) => s.repositoryId === one.id);
      const from = await repository(one.id);
      if (one.id === own.id) await git.start(from, []);
      else
        others.push({
          repository: one,
          commit: start
            ? await git.start(from, [start.commit])
            : await git.main(from),
        });
    }

    const checks: CheckResult[] = [];
    const done = (commit: string | undefined, note?: string): Result => {
      const text = !commit
        ? "The main branch was not changed."
        : work.takeBack
          ? "The ticket was taken out of the main branch."
          : "The ticket is in the main branch.";
      return {
        kind: "done",
        ...(commit ? { commit } : {}),
        documents: [
          {
            type: "handover",
            content: note ? `${text} ${note}` : text,
            facts: [],
          },
        ],
        handover: { done: [text], open: note ? [note] : [], needs: [] },
        checks,
      };
    };
    const move = async (old: string, planned: string) => {
      merging.seal(true);
      const moved = await git.moveMain(source, job.id, old, planned, () =>
        merging.at("main moved"),
      );
      if (moved === "moved") merging.at("files updated");
      else merging.seal(false);
      return moved === "moved";
    };

    const before = await git.planned(source.id, job.id);
    if (before) {
      const main = await git.main(source);
      const there =
        main === before.planned ||
        (await git.isIn(source.id, before.planned, main));
      // It was tested before main moved. Only the files may be left to do.
      if (there && (await move(before.old, before.planned)))
        return done(before.planned);
    }

    for (let n = 0; n < tries; n++) {
      signal.throwIfAborted();
      const main = await git.main(source);
      const made = await git.plan({
        source,
        jobId: job.id,
        main,
        commit: work.commit,
        takeBack: work.takeBack,
        message: `${work.takeBack ? "Take back: " : ""}${ticket.title}\n\nTicket: ${ticket.number}\nJob: ${job.id}\n`,
      });
      if ("conflicts" in made) {
        checks.push(
          failed(
            "Merge with main",
            "The ticket and main fit together.",
            `Both changed the same place: ${made.conflicts.join(", ")}.`,
            "",
          ),
        );
        return done(undefined);
      }
      merging.at("planned");
      const tested = await test(
        dir,
        own,
        [...others, { repository: own, commit: made.commit }],
        material,
        signal,
      );
      if (tested.failed) {
        checks.push(tested.failed);
        return done(undefined);
      }
      merging.at("tested");
      if (await move(main, made.commit))
        return done(made.commit, tested.ran ? undefined : nothing);
    }
    throw new Error(
      "The main branch changed again and again while the ticket was tested.",
    );
  };

  /**
   * The test command of a repository on a commit that joined two copies of a
   * ticket, with what it needs installed and built first.
   */
  const joined = async (
    from: { jobId: string; token: string },
    repositoryId: string,
    commit: string,
    dir: string,
    signal: AbortSignal,
  ): Promise<CheckResult | undefined> => {
    const material = await server.material(from.jobId, from.token, {
      tools: [],
    });
    const own = material.repositories.find((r) => r.id === repositoryId);
    if (!own?.commands.test) return undefined;
    const { recipe: _, ...rest } = material;
    const tested = await test(
      dir,
      own,
      [{ repository: own, commit }],
      rest,
      signal,
    );
    return (
      tested.failed && {
        ...tested.failed,
        check: "Tests on the joined parts",
      }
    );
  };

  return {
    merge,
    joined,
    /** Ends what a killed runner left of its tests. */
    endLeft: () => appsWith([]).endLeft(),
  };
}
