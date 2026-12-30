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

/** Takes work one by one, runs it beside what runs already, and ends it all. */
export function createLoop<W, R>(options: {
  take: () => Promise<W | undefined>;
  send: (work: W, one: R) => Promise<void>;
  handle: (
    work: W,
    doing: { signal: AbortSignal; report: (one: R) => Promise<void> },
  ) => Promise<void>;
  /** Work with the same key takes the place of what is still going on. */
  key?: (work: W) => string | undefined;
  /** What is reported when the handler breaks, and what is written down. */
  wrong: { report: R; did: string; take: string };
  log?: (text: string) => void;
  /** How long to wait when nobody asks. */
  idle?: number;
  longest?: number;
}) {
  const { handle, wrong, idle = 1500, longest = 30_000 } = options;
  const log = options.log ?? (() => {});
  const closing = new AbortController();
  const wait = (ms: number, signal: AbortSignal) =>
    sleep(ms, undefined, { signal }).catch(() => {});
  const running = new Map<string, AbortController>();
  const all = new Set<Promise<void>>();
  /** Those that take each other's place wait until the one before is gone. */
  const lines = new Map<string, Promise<void>>();

  const run = (work: W) => {
    const stop = new AbortController();
    const signal = AbortSignal.any([closing.signal, stop.signal]);
    const key = options.key?.(work);
    const before = key === undefined ? undefined : lines.get(key);
    if (key !== undefined) {
      running.get(key)?.abort();
      running.set(key, stop);
    }
    const report = async (one: R) => {
      let pause = idle;
      for (;;) {
        signal.throwIfAborted();
        try {
          return await options.send(work, one);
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
        log(wrong.did);
        await report(wrong.report);
      }
    })().catch(() => {});
    if (key !== undefined) lines.set(key, done);
    all.add(done);
    void done.finally(() => all.delete(done));
  };

  const loop = async () => {
    let pause = idle;
    while (!closing.signal.aborted) {
      try {
        const work = await options.take();
        pause = idle;
        if (work) {
          run(work);
          continue;
        }
      } catch (error) {
        if (!(error instanceof Away)) log(wrong.take);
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

export function createConnect(options: {
  server: Pick<MessageClient, "takeConnection" | "reportConnection">;
  handle: Handle;
  log?: (text: string) => void;
  /** How long to wait when nobody asks. */
  idle?: number;
  longest?: number;
}) {
  const { server, ...rest } = options;
  return createLoop<ConnectionWork, ConnectionReport>({
    ...rest,
    take: () => server.takeConnection(),
    send: (work, one) => server.reportConnection(work.id, one),
    key: (work) => (replaces.has(work.do) ? work.id : undefined),
    wrong: {
      report: { problem: "Something went wrong on this computer." },
      did: "Something went wrong with the code.",
      take: "The code was not looked at.",
    },
  });
}
