// Brings a ticket into main, or takes it back: makes the commit that main shall
// get, tests it in fresh folders, and moves main only if it is still where it
// was. Code does all of it, no agent.
import type {
  CheckResult,
  ConflictFile,
  JobDelivery,
  Repository as Known,
  MergeConflict,
  TestRun,
} from "@asmodeus/contracts";
import { cover } from "../sandbox/secrets.ts";
import { createProof, nothing } from "./proof.ts";
import type { Result } from "./state.ts";
import type { Merging } from "./worker.ts";

/** How often a merge begins again because main has moved. */
const tries = 5;

export function createMerge(options: Parameters<typeof createProof>[0]) {
  const { server, git, repository } = options;
  const proof = createProof(options);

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
    let conflict: MergeConflict | undefined;
    const collides = (
      repositoryId: string,
      main: string,
      files: ConflictFile[],
    ) => {
      const check = "Merge with main";
      conflict = { repositoryId, main, files };
      checks.push({
        check,
        outcome: "failed",
        failure: {
          check,
          expected: "The ticket and main fit together.",
          happened: `Both changed the same place: ${files.map((one) => one.path).join(", ")}.`,
          log: "",
          tried: [],
        },
      });
      return done(undefined);
    };
    const done = (
      commit: string | undefined,
      note?: string,
      testRuns?: TestRun[],
    ): Result => {
      const text = !commit
        ? `The main branch of ${own.name} was not changed.`
        : work.takeBack
          ? `The ticket was taken out of the main branch of ${own.name}.`
          : `The ticket is in the main branch of ${own.name}.`;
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
        ...(conflict ? { conflict } : {}),
        ...(testRuns ? { testRuns } : {}),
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

    // Nothing goes into main before every repository of the ticket fits.
    if (!work.takeBack)
      for (const one of ticket.repositories) {
        if (one.merged || !one.commit || one.repositoryId === own.id) continue;
        const from = await repository(one.repositoryId);
        const main = await git.main(from);
        await git.start(from, [one.commit]);
        const files = await git.conflict(from, one.commit, main);
        if (files) return collides(one.repositoryId, main, files);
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
        const files = work.takeBack
          ? undefined
          : await git.conflict(source, work.commit, main);
        if (files) return collides(own.id, main, files);
        const check = "Merge with main";
        checks.push({
          check,
          outcome: "failed",
          failure: {
            check,
            expected: "The ticket and main fit together.",
            happened: cover(
              `Both changed the same place: ${made.conflicts.join(", ")}.`,
            ),
            log: "",
            tried: [],
          },
        });
        return done(undefined);
      }
      merging.at("planned");
      // What already fails on main, or only sometimes, does not stop a merge.
      const tested = await proof.judge({
        dir,
        material,
        own,
        all: [...others, { repository: own, commit: made.commit }],
        // One that went into main before belongs to the change as well.
        changed: ticket.repositories.map((one) => one.repositoryId),
        base: main,
        signal,
        sender: { jobId: job.id, delivery: job.delivery, token },
      });
      if (tested.failure) {
        const check = "Tests on main";
        checks.push({
          check,
          outcome: "failed",
          failure: {
            ...tested.failure,
            check,
            expected: "Every command and test ends without an error.",
          },
        });
        return done(undefined);
      }
      merging.at("tested");
      if (await move(main, made.commit))
        return done(
          made.commit,
          tested.reason === nothing ? nothing : undefined,
          [tested],
        );
    }
    throw new Error(
      "The main branch changed again and again while the ticket was tested.",
    );
  };

  return {
    merge,
    /** Ends what a killed runner left of its tests. */
    endLeft: proof.endLeft,
  };
}
