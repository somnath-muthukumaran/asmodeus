// The jobs of the app, worked on by the same engine as those of the command,
// and what the server is told about the coding tools.
import { availableParallelism, freemem, hostname } from "node:os";
import type { ToolHere } from "@asmodeus/contracts";
import type { ByApp } from "../by-app.ts";
import { foldersOf, readComputer } from "../computer.ts";
import { createRunner, type Made } from "../jobs/index.ts";
import { cover } from "../sandbox/secrets.ts";
import type { MessageClient } from "./client.ts";
import { versions } from "./runner.ts";

/** The same after a new start, whatever network the computer is in. */
export const computerName = () => hostname().split(".")[0] || "this computer";

/** The most copies at once, by the cores and the free memory. */
export const mostCopies = (cores = availableParallelism(), free = freemem()) =>
  Math.max(1, Math.min(4, Math.floor(cores / 3), Math.floor(free / 2 ** 31)));

export async function startJobs(options: {
  app: ByApp;
  data: string;
  env: NodeJS.ProcessEnv;
  server: Pick<MessageClient, "repository">;
  made: Made;
  log: (text: string) => void;
}) {
  const { app, data, env, server, made } = options;
  const log = (text: string) => options.log(cover(text));
  // Looked for when the first job needs them, and once.
  let folders: Promise<string[]> | undefined;
  const worker = await createRunner({
    data,
    env,
    url: app.server,
    session: async () => app.secret,
    versions,
    computer: computerName(),
    most: mostCopies(),
    onlyAsked: true,
    made,
    toolchains: () => {
      folders ??= readComputer(env, data).then(foldersOf);
      return folders;
    },
    repository: async (id) => {
      const found = await server.repository(id);
      const { name, place, mainBranch, protectedFiles } = found;
      return { id, name, place, mainBranch, protectedFiles };
    },
    log,
  });
  worker.stopped.catch(() => log("No more jobs are taken."));
  return worker;
}

/**
 * Says which coding tools this computer has and which code it cannot open, at the start, after a check, and
 * whenever it changes. No model is used for it.
 */
export function createTell(options: {
  server: Pick<MessageClient, "toolsHere">;
  tools: () => Promise<ToolHere[]>;
  /** The repositories that cannot be opened here. */
  unreachable?: () => Promise<string[]>;
  log?: (text: string) => void;
  every?: number;
}) {
  const { server, tools, unreachable, every = 30_000 } = options;
  let said = "";
  let telling: Promise<void> = Promise.resolve();
  let over = false;
  const once = async () => {
    if (over) return;
    try {
      const all = await tools();
      const closed = await unreachable?.().catch(() => undefined);
      const text = JSON.stringify([all, closed]);
      if (text === said || over) return;
      await server.toolsHere(all, closed);
      said = text;
    } catch {
      // Tried again soon.
      options.log?.("The coding tools were not reported.");
    }
  };
  const tell = () => {
    telling = telling.then(once);
    return telling;
  };
  const timer = setInterval(tell, every);
  void tell();
  return {
    tell,
    async close() {
      over = true;
      clearInterval(timer);
      await telling;
    },
  };
}
