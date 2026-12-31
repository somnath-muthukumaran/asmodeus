// The runner with everything it needs: closed spaces, coding tools and jobs.
import { join, sep } from "node:path";
import type { Effort, ToolHere } from "@asmodeus/contracts";
import { read } from "../briefing/answer.ts";
import { createBrief, type MakingBriefs } from "../briefing/brief.ts";
import {
  createProviders,
  defaultSizes,
  type RunPlace,
  toolKeys,
} from "../providers/index.ts";
import { checkedBeforeWork } from "../providers/ready.ts";
import type { ToolKey } from "../providers/types.ts";
import { createTakeover } from "../runs/takeover/index.ts";
import { createSpaces, type Reach } from "../sandbox/launch.ts";
import { createGit } from "./git.ts";
import { createMerge } from "./merge.ts";
import { createPlaces } from "./places.ts";
import { createProof } from "./proof.ts";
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

const levels: Effort[] = ["low", "medium", "high"];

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
        const started = await providers.start({
          ...run,
          reads: reach.readOnly,
        });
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

/** Says for each coding tool whether it may get work, and with which models. */
export function createToolsHere(
  providers: ReturnType<typeof createTools>["providers"],
  options: {
    /** Until when the plan of a tool is used up. */
    usedUntil: (tool: ToolKey) => number | undefined;
    /** The order in which the person likes the tools. */
    order?: () => ToolKey[];
    log?: (text: string) => void;
    /**
     * No tool is tried by itself. It gets work after a check that the person
     * asked for, and is only checked again after an update of it.
     */
    onlyAsked?: boolean;
  },
) {
  const { order, log, onlyAsked } = options;
  const checked = checkedBeforeWork(providers, {
    // Another version can have other models.
    checked: (tool) => named.delete(tool),
    ...(log ? { log } : {}),
  });
  const mayWork = async (tool: ToolKey) =>
    !onlyAsked
      ? checked(tool)
      : (await providers.mayWork(tool)) ||
        ((await providers.passedBefore(tool)) && checked(tool));
  // Asked once: it takes a start of the tool.
  const named = new Map<
    ToolKey,
    Pick<ToolHere, "models" | "prices" | "listed">
  >();
  const modelsOf = async (tool: ToolKey) => {
    const before = named.get(tool);
    if (before) return before;
    const listed = await providers.models(tool);
    const models = Object.fromEntries(
      Object.entries(defaultSizes(tool, listed)).map(([size, one]) => [
        size,
        one.model,
      ]),
    );
    const prices = await providers.prices(
      tool,
      listed.map((one) => one.key),
    );
    const efforts: Record<string, Effort[]> = {};
    for (const one of listed) {
      const known = levels.filter((level) => one.efforts.includes(level));
      if (known.length) efforts[one.key] = known;
    }
    const known = {
      models,
      efforts,
      listed: listed.map((one) => one.key),
      ...(prices.length ? { prices } : {}),
    };
    if (Object.keys(models).length) named.set(tool, known);
    return known;
  };
  const here = async (): Promise<ToolHere[]> => {
    const all = await Promise.all(
      (order?.() ?? toolKeys).map(async (tool) => {
        // Ready: installed, signed in, its closed space passed here, and it
        // says which models it has.
        const { models = {}, ...prices } = (await mayWork(tool))
          ? await modelsOf(tool).catch((): Partial<ToolHere> => ({}))
          : {};
        const ready = Object.keys(models).length > 0;
        const until = options.usedUntil(tool);
        return {
          tool,
          ready,
          usedUp: until !== undefined,
          ...(until ? { usedUntil: new Date(until).toISOString() } : {}),
          models,
          ...prices,
        };
      }),
    );
    // Only Claude Code names a strong model. The usual model of another tool
    // stands for it only when there is no other tool.
    const one = all.filter((t) => t.ready).length === 1;
    return all.map(({ models, ...t }) => {
      const { strong, ...lower }: Record<string, string> = models;
      return {
        ...t,
        models: t.tool === "claude" || one ? models : lower,
      };
    });
  };
  /** After a check, its models are asked for again. */
  return Object.assign(here, {
    forget: (tool: ToolKey) => void named.delete(tool),
  });
}

export type Made = {
  providers: ReturnType<typeof createTools>["providers"];
  tools: Tools;
};

export async function createRunner(
  options: Omit<
    WorkerOptions,
    | "server"
    | "git"
    | "places"
    | "tools"
    | "brief"
    | "merge"
    | "prove"
    | "breaks"
    | "again"
    | "read"
  > &
    Pick<MakingBriefs, "toolchains" | "fetch"> &
    Parameters<typeof createServerClient>[0] & {
      env: NodeJS.ProcessEnv;
      /** The most copies on this computer. */
      most: number;
      /** The order in which the person likes the tools. */
      order?: () => ToolKey[];
      /** As for `createToolsHere`. */
      onlyAsked?: boolean;
      /** What is used for more than the jobs, when it was made already. */
      made?: Made;
    },
) {
  const { data, env, most, url, session, versions, ...rest } = options;
  const { toolchains, fetch, order, onlyAsked, made, ...worker } = rest;
  const places = createPlaces({ most });
  const { providers, tools } = made ?? createTools({ data, env });
  const server = createServerClient({ url, session, versions });
  const git = createGit({ data, ...(env.PATH ? { path: env.PATH } : {}) });
  const toolsHere = createToolsHere(providers, {
    usedUntil: places.usedUntil,
    ...(order ? { order } : {}),
    ...(onlyAsked ? { onlyAsked } : {}),
    ...(worker.log ? { log: worker.log } : {}),
  });
  const testing = {
    data,
    env,
    server,
    git,
    repository: worker.repository,
    ...(toolchains ? { toolchains } : {}),
  };
  const merging = createMerge(testing);
  const proof = createProof(testing);
  const running = await createWorker({
    ...worker,
    merge: merging.merge,
    prove: proof.prove,
    breaks: proof.breaks,
    again: proof.again,
    read,
    data,
    server,
    git,
    brief: createBrief({
      data,
      server,
      git,
      tools: toolsHere,
      ...(toolchains ? { toolchains } : {}),
      ...(fetch ? { fetch } : {}),
    }),
    places,
    tools: {
      start: tools.start,
      async endLeft() {
        await tools.endLeft();
        await merging.endLeft();
      },
    },
  });
  const takeover = createTakeover({
    data,
    computer: worker.computer,
    server,
    git,
    repository: worker.repository,
    tryOut: proof.tryOut,
    ...(worker.log ? { log: worker.log } : {}),
  });
  return {
    ...running,
    toolsHere,
    async close() {
      await Promise.all([running.close(), takeover.close()]);
    },
  };
}
