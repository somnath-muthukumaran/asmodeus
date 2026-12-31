// Takes the messages that wait, lets `think` work on each, and hands in what it
// found. Nothing here starts a coding tool by itself.
import { setTimeout as sleep } from "node:timers/promises";
import type { ReadSoFar, ToolHere } from "@asmodeus/contracts";
import { Away, Refused } from "../jobs/server.ts";
import type { MessageClient } from "./client.ts";
import type { MessageAnswer, MessageWork } from "./types.ts";

export const tookTooLong = "It took too long.";

/** Has to end soon after the signal, and then still names what it used. */
export type Think = (
  work: MessageWork,
  signal: AbortSignal,
  found?: (soFar: ReadSoFar) => void,
) => Promise<MessageAnswer>;

/** Messages that are worked on at the same time. */
const most = 2;

export function createAnswers(options: {
  server: MessageClient;
  tools: () => Promise<ToolHere[]>;
  think: Think;
  log?: (text: string) => void;
  /** How long to wait when nothing waits. */
  idle?: number;
  longest?: number;
  limits?: {
    reading: number;
    answering: number;
    drawing: number;
    mapping: number;
  };
  /** How long `think` may take to end after its time is over. */
  grace?: number;
}) {
  const { server, tools, think, idle = 1500, longest = 30_000 } = options;
  const limits = options.limits ?? {
    reading: 180_000,
    answering: 600_000,
    drawing: 1_500_000,
    mapping: 1_200_000,
  };
  const grace = options.grace ?? 10_000;
  const log = options.log ?? (() => {});
  const closing = new AbortController();
  const closed = new Promise<undefined>((done) =>
    closing.signal.addEventListener("abort", () => done(undefined)),
  );
  const thinking = new Set<Promise<MessageAnswer>>();
  const working = new Set<Promise<void>>();
  const wait = (ms: number) =>
    sleep(ms, undefined, { signal: closing.signal }).catch(() => {});

  let said = "";
  /** Only words of our own, or of the server. Said once until it changes. */
  const problem = (error: unknown) => {
    const text =
      error instanceof Away || error instanceof Refused
        ? error.message
        : "Something went wrong with the messages.";
    if (text !== said) log(text);
    said = text;
  };

  const thought = async (work: MessageWork): Promise<MessageAnswer> => {
    const limit =
      work.step === "reading" || work.step === "choosing"
        ? limits.reading
        : work.step === "drawing"
          ? limits.drawing
          : work.step === "mapping"
            ? limits.mapping
            : limits.answering;
    const stop = new AbortController();
    let late = false;
    const timer = setTimeout(() => {
      late = true;
      stop.abort();
    }, limit);
    const halt = () => stop.abort();
    closing.signal.addEventListener("abort", halt);
    const done = new AbortController();
    const givenUp = new Promise<MessageAnswer>((found) =>
      stop.signal.addEventListener("abort", () => {
        sleep(grace, undefined, { signal: done.signal }).then(
          () => found({ failed: tookTooLong, usage: [] }),
          () => {},
        );
      }),
    );
    try {
      const result = await Promise.race([
        think(work, stop.signal, (soFar) => {
          server.progress(work.messageId, work.token, soFar).catch(() => {});
        }).catch(
          (): MessageAnswer => ({
            failed: "The coding tool could not answer. Try it again.",
            usage: [],
          }),
        ),
        givenUp,
      ]);
      return late ? { failed: tookTooLong, usage: result.usage } : result;
    } finally {
      done.abort();
      clearTimeout(timer);
      closing.signal.removeEventListener("abort", halt);
    }
  };

  const handle = async (work: MessageWork) => {
    const one = thought(work);
    thinking.add(one);
    const answer = await one;
    thinking.delete(one);
    let pause = idle;
    // Sent until the server has taken it or refused it.
    while (!closing.signal.aborted) {
      try {
        await server.answer(work.messageId, work.token, answer);
        return;
      } catch (error) {
        problem(error);
        // Also the answer of a message that somebody stopped.
        if (error instanceof Refused) return;
        await wait(pause);
        pause = Math.min(pause * 2, longest);
      }
    }
  };

  const loop = async () => {
    let pause = idle;
    while (!closing.signal.aborted) {
      if (working.size >= most) {
        await Promise.race([...working, closed]);
        continue;
      }
      try {
        // Asking a coding tool can cost a tiny task, so only when there is work.
        if (!(await server.waits())) {
          pause = idle;
          said = "";
          await wait(idle);
          continue;
        }
        const here = await Promise.race([tools(), closed]);
        if (!here) return;
        const work = await server.take(here);
        pause = idle;
        said = "";
        if (closing.signal.aborted) return;
        if (!work) await wait(idle);
        else {
          const one: Promise<void> = handle(work)
            .catch(problem)
            .finally(() => working.delete(one));
          working.add(one);
        }
      } catch (error) {
        problem(error);
        pause = Math.min(pause * 2, longest);
        await wait(pause);
      }
    }
  };
  void loop();

  return {
    /** Takes nothing more and ends the work on what was taken. */
    async close() {
      closing.abort();
      await Promise.allSettled(thinking);
    },
  };
}
