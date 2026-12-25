// The runner with everything it needs: closed spaces, coding tools and jobs.
import { join, sep } from "node:path";
import { createProviders, type RunPlace } from "../providers/index.ts";
import { createSpaces, type Reach } from "../sandbox/launch.ts";
import { createGit } from "./git.ts";
import { createPlaces } from "./places.ts";
import { createServerClient } from "./server.ts";
import { createWorker, type Tools, type WorkerOptions } from "./worker.ts";

export type * from "./state.ts";
export type * from "./worker.ts";

/** Checking a tool and listing its models need nothing but their own folder. */
export function reachOfCheck(data: string, folder: string): Reach | undefined {
  if (!["checks", "asking"].some((n) => folder.startsWith(join(data, n) + sep)))
    return undefined;
  return { readOnly: [], toolchains: [], internet: "none", protectedFiles: [] };
}

/** The coding tools, each run in a closed space of its own. */
export function createTools(options: { data: string; env: NodeJS.ProcessEnv }) {
  const { data, env } = options;
  // By folder, because a run gets its id only when it starts.
  const reaches = new Map<string, Reach>();
  const spaces = createSpaces({
    data,
    env,
    reach(run: RunPlace) {
      const reach = reaches.get(run.folder) ?? reachOfCheck(data, run.folder);
      if (!reach) throw new Error("Nobody said what this run may reach.");
      return reach;
    },
  });
  const providers = createProviders(
    { data, env, launch: spaces.launch, ended: spaces.ended },
    { spaceTest: spaces.test },
  );
  const tools: Tools = {
    endLeft: spaces.endLeft,
    async start(run, reach) {
      if (!(await providers.mayWork(run.tool)))
        throw new Error(
          "This tool is not signed in, or its closed space did not pass the test.",
        );
      reaches.set(run.folder, reach);
      try {
        const started = await providers.start(run);
        const close = started.close.bind(started);
        started.close = async () => {
          await close();
          reaches.delete(run.folder);
        };
        return started;
      } catch (error) {
        reaches.delete(run.folder);
        throw error;
      }
    },
  };
  return { providers, tools };
}

export function createRunner(
  options: Omit<WorkerOptions, "server" | "git" | "places" | "tools"> &
    Parameters<typeof createServerClient>[0] & {
      env: NodeJS.ProcessEnv;
      /** The most copies on this computer. */
      most: number;
    },
) {
  const { data, env, most, url, session, versions, ...rest } = options;
  return createWorker({
    ...rest,
    data,
    server: createServerClient({ url, session, versions }),
    git: createGit({ data, ...(env.PATH ? { path: env.PATH } : {}) }),
    places: createPlaces({ most }),
    tools: createTools({ data, env }).tools,
  });
}
