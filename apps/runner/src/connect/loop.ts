// Takes what the server wants done with code, and reports what came of it. What
// is done is given to it, so that it can also be made up.
import { setTimeout as sleep } from "node:timers/promises";
import type { ConnectionReport, ConnectionWork } from "@asmodeus/contracts";
import type { MessageClient } from "../chat/client.ts";
import { Away, Refused } from "../jobs/server.ts";

export interface Doing {
  /** Aborted when the work is over: cancelled, replaced, or at the end. */
  signal: AbortSignal;
  /** Waits for a server that is away. Throws when nobody waits any more. */
  report(one: ConnectionReport): Promise<void>;
}

export type Handle = (work: ConnectionWork, doing: Doing) => Promise<void>;

/**
 * These take the place of what is still going on for the same code. The others
 * run beside it, so that rules are not held back by an app that is running.
 */
const replaces = new Set<ConnectionWork["do"]>(["look", "start", "stop"]);

export function createConnect(options: {
  server: Pick<MessageClient, "takeConnection" | "reportConnection">;
  handle: Handle;
  log?: (text: string) => void;
  /** How long to wait when nobody asks. */
  idle?: number;
  longest?: number;
}) {
  const { server, handle, idle = 1500, longest = 30_000 } = options;
  const log = options.log ?? (() => {});
  const closing = new AbortController();
  const wait = (ms: number, signal: AbortSignal) =>
    sleep(ms, undefined, { signal }).catch(() => {});
  const running = new Map<string, AbortController>();
  const all = new Set<Promise<void>>();
  /** Those that take each other's place wait until the one before is gone. */
  const lines = new Map<string, Promise<void>>();

  const run = (work: ConnectionWork) => {
    const stop = new AbortController();
    const signal = AbortSignal.any([closing.signal, stop.signal]);
    const takes = replaces.has(work.do);
    const before = takes ? lines.get(work.id) : undefined;
    if (takes) {
      running.get(work.id)?.abort();
      running.set(work.id, stop);
    }
    const report = async (one: ConnectionReport) => {
      let pause = idle;
      for (;;) {
        signal.throwIfAborted();
        try {
          return await server.reportConnection(work.id, one);
        } catch (error) {
          if (error instanceof Refused) {
            stop.abort();
            throw error;
          }
          await wait(pause, signal);
          pause = Math.min(pause * 2, longest);
        }
      }
    };
    const done = (async () => {
      await before;
      try {
        await handle(work, { signal, report });
      } catch {
        if (signal.aborted) return;
        log("Something went wrong with the code.");
        await report({ problem: "Something went wrong on this computer." });
      }
    })().catch(() => {});
    if (takes) lines.set(work.id, done);
    all.add(done);
    void done.finally(() => all.delete(done));
  };

  const loop = async () => {
    let pause = idle;
    while (!closing.signal.aborted) {
      try {
        const work = await server.takeConnection();
        pause = idle;
        if (work) {
          run(work);
          continue;
        }
      } catch (error) {
        if (!(error instanceof Away)) log("The code was not looked at.");
        pause = Math.min(pause * 2, longest);
      }
      await wait(pause, closing.signal);
    }
  };
  const looping = loop();

  return {
    async close() {
      closing.abort();
      await looping;
      await Promise.all(all);
    },
  };
}
