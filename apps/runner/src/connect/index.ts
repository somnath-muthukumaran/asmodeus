// Connects code for a person: looks at it, saves what they ask for, starts it,
// and adds the rules they were shown. Only code, no model.
import { randomUUID } from "node:crypto";
import { readdir } from "node:fs/promises";
import type { FoundRepository } from "@asmodeus/contracts";
import { foldersOf, readComputer } from "../computer.ts";
import { createGit, isAddress, NeedsPerson } from "../jobs/git.ts";
import { findCalls } from "./calls.ts";
import { createConnect, type Handle } from "./loop.ts";
import { makeProduct } from "./product.ts";
import { idOf, look, lookAt, lookAtEach, Problem } from "./read.ts";
import { beginGit, saveChanges } from "./save.ts";
import { endStarts, type Starting, startCode } from "./start.ts";

export interface Connecting extends Omit<Starting, "toolchains"> {
  log?: (text: string) => void;
}

/** Writes the rules that were shown as one commit on main. */
export async function addRules(
  repository: FoundRepository,
  data: string,
  env: NodeJS.ProcessEnv,
) {
  const { place, mainBranch, rules, name } = repository;
  if (isAddress(place))
    throw new Problem(
      `“${name}” was connected by its address, so AGENTS.md is not added. Add it there yourself.`,
    );
  if (!rules || !mainBranch) return;
  const git = createGit({ data, ...(env.PATH ? { path: env.PATH } : {}) });
  const source = { id: idOf(place), place, mainBranch, protectedFiles: [] };
  const job = randomUUID();
  const is = (path: string) => path.toLowerCase() === "agents.md";
  const exists = new Problem(`“${name}” has an AGENTS.md. It stays as it is.`);
  if ((await git.paths(source.id, await git.main(source))).some(is))
    throw exists;
  const { old, planned } = await git.addFile(
    source,
    job,
    "AGENTS.md",
    rules,
    "Add rules for agents\n",
  );
  // Right before it is written, once more.
  if (
    (await git.paths(source.id, old)).some(is) ||
    (await readdir(place)).some(is)
  )
    throw exists;
  if ((await git.moveMain(source, job, old, planned)) === "changed")
    throw new Problem(`The main branch of “${name}” has moved. Try again.`);
}

/** What a person is told as it is. */
const told = (error: unknown): error is Error =>
  error instanceof Problem || error instanceof NeedsPerson;

export function createHandle(options: Connecting): Handle {
  const { data, env } = options;
  /** What was found for each connection, to report a list as a whole. */
  const found = new Map<string, FoundRepository[]>();
  const computer = () => readComputer(env, data);

  return async (work, { signal, report }) => {
    const lookAgain = async (repository: FoundRepository) => {
      const now: FoundRepository = {
        ...(await look(repository.place, await computer())),
        key: repository.key,
        name: repository.name,
      };
      const all = found.get(work.id) ?? [repository];
      const list = all.map((one) => (one.key === now.key ? now : one));
      found.set(work.id, list);
      return list;
    };
    try {
      if (work.do === "look") {
        const reads = {
          data,
          computer: await computer(),
          ...(env.HOME ? { home: env.HOME } : {}),
        };
        const list = work.repositories.length
          ? await lookAtEach(work.repositories, reads)
          : await lookAt(work.from, reads);
        found.set(work.id, list);
        await report({ found: list, calls: await findCalls(list) });
        return;
      }
      if (work.do === "make_product" && work.product) {
        const place = await makeProduct(work.from, work.product, {
          computer: await computer(),
          env,
        });
        const list = await lookAt(place, { data, computer: await computer() });
        await report({ found: list });
        return;
      }
      const [first] = work.repositories;
      if (work.do === "begin_git" && first) {
        await beginGit(first.place);
        const list = await lookAgain(first);
        await report({ found: list, calls: await findCalls(list) });
      } else if (work.do === "save_changes" && first) {
        const saved = await saveChanges(first.place, data);
        await report({ saved, found: await lookAgain(first) });
      } else if (work.do === "start") {
        const toolchains = foldersOf(await computer());
        await startCode(work.repositories, {
          ...options,
          toolchains,
          signal,
          report: (start) => report({ start }),
        });
      } else if (work.do === "add_rules") {
        // The connection may be gone by now, so all are written first.
        const written: FoundRepository[] = [];
        const problems: string[] = [];
        for (const one of work.repositories) {
          if (one.hasRules || !one.rules) continue;
          try {
            await addRules(one, data, env);
            written.push(one);
          } catch (error) {
            if (!told(error)) throw error;
            problems.push(error.message);
          }
        }
        let list: FoundRepository[] = [];
        for (const one of written) list = await lookAgain(one);
        if (problems.length) await report({ problem: problems.join(" ") });
        else if (list.length) await report({ found: list });
      }
    } catch (error) {
      if (signal.aborted) return;
      if (!told(error)) throw error;
      await report({ problem: error.message });
    }
  };
}

export async function createConnector(
  options: Connecting & {
    server: Parameters<typeof createConnect>[0]["server"];
  },
) {
  const { server, log } = options;
  await endStarts(options).catch(() =>
    log?.("What an earlier start left behind could not be removed."),
  );
  return createConnect({
    server,
    handle: createHandle(options),
    ...(log ? { log } : {}),
  });
}
