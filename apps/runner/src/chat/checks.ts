// Looks for the coding tools when their person asks for it, and says what was
// found. Nothing here starts a coding tool by itself.
import { setTimeout as sleep } from "node:timers/promises";
import type { ToolCheckResult } from "@asmodeus/contracts";
import { Away, Refused } from "../jobs/server.ts";
import type { MessageClient } from "./client.ts";

export function createChecks(options: {
  server: Pick<MessageClient, "toolsToCheck" | "toolChecked">;
  check: (tool: string) => Promise<ToolCheckResult>;
  log?: (text: string) => void;
  /** How long to wait when nobody asks. */
  idle?: number;
  longest?: number;
}) {
  const { server, check, idle = 1500, longest = 30_000 } = options;
  const log = options.log ?? (() => {});
  const closing = new AbortController();
  const wait = (ms: number) =>
    sleep(ms, undefined, { signal: closing.signal }).catch(() => {});

  const one = async (tool: string) => {
    const result = await check(tool).catch(
      (): ToolCheckResult => ({
        found: "failed",
        reason: "It could not be checked.",
      }),
    );
    let pause = idle;
    while (!closing.signal.aborted) {
      try {
        return await server.toolChecked(tool, result);
      } catch (error) {
        // The server was started anew and nobody waits for it any more.
        if (error instanceof Refused) return;
        await wait(pause);
        pause = Math.min(pause * 2, longest);
      }
    }
  };

  const loop = async () => {
    let pause = idle;
    while (!closing.signal.aborted) {
      try {
        for (const tool of await server.toolsToCheck()) void one(tool);
        pause = idle;
      } catch (error) {
        if (!(error instanceof Away)) log("The coding tools were not checked.");
        pause = Math.min(pause * 2, longest);
      }
      await wait(pause);
    }
  };
  const looping = loop();

  return {
    async close() {
      closing.abort();
      await looping;
    },
  };
}
