// How many copies may run on this computer. The server knows the limit of the
// strategy. Here it is the memory, and what the plan of each tool takes.
import { execFile } from "node:child_process";
import { freemem, totalmem } from "node:os";
import { promisify } from "node:util";
import type { ToolKey } from "../providers/types.ts";
import { planOver } from "../runs/handoff/plan.ts";

/** One copy with its tool, its service and what it builds. */
export const memoryForCopy = 1.5 * 2 ** 30;
const firstWait = 60_000;
const longestWait = 15 * 60_000;
const growAfter = 10 * 60_000;

export async function freeMemory(): Promise<number> {
  if (process.platform !== "darwin") return freemem();
  // On a Mac, memory that is only used until somebody needs it counts as taken.
  const { stdout } = await promisify(execFile)("/usr/sbin/sysctl", [
    "-n",
    "kern.memorystatus_level",
  ]);
  return (totalmem() * Number(stdout)) / 100;
}

const refusal =
  /too many requests|rate.?limit|\b429\b|overloaded|usage limit|quota/i;

/** Says whether a tool gave up because it takes no more now. */
export const tooMany = (reason: string) =>
  refusal.test(reason) || planOver(reason) !== undefined;

export function createPlaces(options: {
  most: number;
  now?: () => number;
  memory?: () => Promise<number>;
}) {
  const now = options.now ?? Date.now;
  const memory = options.memory ?? freeMemory;
  const running = new Map<string, ToolKey>();
  const limits = new Map<
    ToolKey,
    { most: number; until: number; wait: number; since: number }
  >();

  /** Until when the plan of a tool takes no more. */
  const plans = new Map<ToolKey, number>();
  const usedUntil = (tool: ToolKey) => {
    const until = plans.get(tool);
    return until !== undefined && until > now() ? until : undefined;
  };

  const limit = (tool: ToolKey) => {
    const one = limits.get(tool);
    if (!one) return options.most;
    // One more after each quiet while.
    const grown = Math.max(0, Math.floor((now() - one.since) / growAfter));
    if (one.most + grown >= options.most) {
      limits.delete(tool);
      return options.most;
    }
    return one.most + grown;
  };
  const used = (tool: ToolKey) =>
    [...running.values()].filter((one) => one === tool).length;

  return {
    limit,
    /** Whether another copy has room, whatever its tool will be. */
    async free(working: number) {
      if (working >= options.most) return false;
      // One copy always may, or nothing would ever happen here.
      return working === 0 || (await memory()) >= memoryForCopy;
    },
    /** Gives a place to a job, if its tool takes one more now. */
    enter(jobId: string, tool: ToolKey) {
      const waits = (limits.get(tool)?.until ?? 0) > now();
      if (waits || used(tool) >= limit(tool)) return false;
      running.set(jobId, tool);
      return true;
    },
    leave: (jobId: string) => void running.delete(jobId),
    usedUntil,
    /**
     * The tool takes no more. When its plan is used up, other tools go on until
     * it is back. Otherwise it gets half of the copies, and a wait.
     */
    refused(tool: ToolKey, reason: string) {
      const until = planOver(reason, now());
      if (until !== undefined) {
        plans.set(tool, until);
        return;
      }
      const before = limits.get(tool);
      const wait = before ? Math.min(before.wait * 2, longestWait) : firstWait;
      const most = Math.max(
        1,
        Math.floor(Math.min(limit(tool), used(tool)) / 2),
      );
      limits.set(tool, {
        most,
        wait,
        until: now() + wait,
        since: now() + wait,
      });
    },
  };
}

export type Places = ReturnType<typeof createPlaces>;
