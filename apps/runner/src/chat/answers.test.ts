import { setTimeout as sleep } from "node:timers/promises";
import { afterEach, expect, test, vi } from "vitest";
import { createAnswers, type Think } from "./answers.ts";
import { createMessageClient } from "./client.ts";
import { madeUpServer, tool, work } from "./testing.ts";
import type { MessageWork } from "./types.ts";

const after: (() => unknown)[] = [];
afterEach(async () => {
  for (const one of after.splice(0).reverse()) await one();
});

const wait = { timeout: 5000, interval: 5 };

async function start(
  think: Think,
  takes: MessageWork[] = [work()],
  more: Partial<Parameters<typeof createAnswers>[0]> = {},
  url?: string,
) {
  const server = await madeUpServer(takes);
  after.push(server.close);
  const log: string[] = [];
  const answers = createAnswers({
    server: createMessageClient({
      url: url ?? server.url,
      session: async () => "secret-of-this-start",
      versions: { base: "1", skills: "1", rules: "1" },
    }),
    tools: async () => [tool],
    think,
    log: (text) => log.push(text),
    idle: 5,
    longest: 20,
    ...more,
  });
  after.push(answers.close);
  return { server, answers, log };
}

const wishes: Think = async () => ({ wishes: [], usage: [] });
const forever: Think = (_, signal) =>
  new Promise((done) =>
    signal.addEventListener("abort", () =>
      done({
        failed: "ended",
        usage: [
          {
            provider: "claude",
            model: "made-up",
            size: "standard",
            input: 7,
            output: 1,
            howKnown: "not_known",
            coveredByPlan: true,
          },
        ],
      }),
    ),
  );

test("a message is taken once and answered with its token", async () => {
  const think = vi.fn(wishes);
  const { server } = await start(think);
  // It goes on asking, but takes nothing and asks no tool while nothing waits.
  await vi.waitFor(() => expect(server.seen.length).toBeGreaterThan(8), wait);

  expect(server.takes()).toHaveLength(1);
  expect(think).toHaveBeenCalledTimes(1);
  expect(server.takes()[0]?.body).toEqual({
    versions: { base: "1", skills: "1", rules: "1" },
    tools: [tool],
  });
  expect(server.takes()[0]?.headers.authorization).toBe(
    "Bearer secret-of-this-start",
  );
  const [answer, ...rest] = server.answers();
  expect(rest).toEqual([]);
  expect(answer?.path).toBe("/messages/m1/answer");
  expect(answer?.headers["job-token"]).toBe("token-of-the-message");
  expect(answer?.body).toEqual({ wishes: [], usage: [] });
});

test("without the server it waits, and goes on when it is back", async () => {
  const { server, log } = await start(wishes, []);
  server.state.fail.push(
    { path: "take", status: 500 },
    { path: "take", status: 503 },
    { path: "answer", status: 500 },
    { path: "answer", status: 401 },
  );
  server.state.takes.push(work());
  await vi.waitFor(() => expect(server.answers()).toHaveLength(3), wait);
  expect(
    new Set(server.answers().map((a) => JSON.stringify(a.body))).size,
  ).toBe(1);
  expect(log).toContain("The server answered with 500.");
});

test("a server that cannot be reached does not end it", async () => {
  const { log } = await start(wishes, [], {}, "http://127.0.0.1:1");
  await vi.waitFor(
    () => expect(log).toEqual(["The server cannot be reached."]),
    wait,
  );
});

test("a failed run is handed in with plain words", async () => {
  const { server } = await start(async () => {
    throw new Error("INSTRUCTIONS token-of-the-message");
  });
  await vi.waitFor(() => expect(server.answers()).toHaveLength(1), wait);
  expect(server.answers()[0]?.body).toEqual({
    failed: "The coding tool could not answer. Try it again.",
    usage: [],
  });
});

test.each(["reading", "answering", "drawing"] as const)(
  "%s that takes too long is ended",
  async (step) => {
    const limits = {
      reading: 60_000,
      answering: 60_000,
      drawing: 60_000,
      mapping: 60_000,
      [step]: 10,
    };
    const { server } = await start(forever, [work({ step })], { limits });
    await vi.waitFor(() => expect(server.answers()).toHaveLength(1), wait);
    expect(server.answers()[0]?.body).toMatchObject({
      failed: "It took too long.",
      usage: [{ input: 7 }],
    });
  },
);

test("one that does not end after its time is given up", async () => {
  const { server } = await start(() => new Promise(() => {}), [work()], {
    limits: { reading: 5, answering: 5, drawing: 5, mapping: 5 },
    grace: 5,
  });
  await vi.waitFor(() => expect(server.answers()).toHaveLength(1), wait);
  expect(server.answers()[0]?.body).toEqual({
    failed: "It took too long.",
    usage: [],
  });
});

test("the refusal of a stopped message ends the sending", async () => {
  const { server, log } = await start(wishes, []);
  server.state.fail.push({ path: "answer", status: 409, code: "wrong_step" });
  server.state.takes.push(work(), work({ messageId: "m2" }));
  await vi.waitFor(() => expect(server.answers()).toHaveLength(2), wait);
  await sleep(50);
  expect(server.answers().map((a) => a.path)).toEqual([
    "/messages/m1/answer",
    "/messages/m2/answer",
  ]);
  expect(log).toEqual(["Not possible."]);
});

test("the logs never hold the instructions, the token or the session", async () => {
  const { server, log } = await start(async () => {
    throw new Error("INSTRUCTIONS token-of-the-message secret-of-this-start");
  }, []);
  server.state.fail.push(
    { path: "answer", status: 500 },
    { path: "answer", status: 409, code: "wrong_step" },
  );
  server.state.takes.push(work());
  await vi.waitFor(() => expect(server.answers()).toHaveLength(2), wait);
  await vi.waitFor(() => expect(log).toHaveLength(2), wait);
  expect(log.join(" ")).not.toMatch(
    /INSTRUCTIONS|token-of|secret-of-this-start/,
  );
});

test("two messages at the same time at most", async () => {
  const release: (() => void)[] = [];
  const think = vi.fn<Think>(
    () =>
      new Promise((done) =>
        release.push(() => done({ wishes: [], usage: [] })),
      ),
  );
  const { server } = await start(
    think,
    ["a", "b", "c"].map((messageId) => work({ messageId })),
  );
  await vi.waitFor(() => expect(think).toHaveBeenCalledTimes(2), wait);
  await sleep(50);
  expect(server.takes()).toHaveLength(2);
  release[0]?.();
  await vi.waitFor(() => expect(think).toHaveBeenCalledTimes(3), wait);
  for (const one of release) one();
});

test("close ends the work and the taking, and sends nothing", async () => {
  let ended = false;
  const think = vi.fn<Think>((given, signal) =>
    forever(given, signal).finally(() => {
      ended = true;
    }),
  );
  const { server, answers } = await start(think);
  await vi.waitFor(() => expect(think).toHaveBeenCalled(), wait);
  await answers.close();
  expect(ended).toBe(true);
  const takes = server.takes().length;
  await sleep(50);
  expect(server.takes().length).toBeLessThanOrEqual(takes + 1);
  expect(server.answers()).toEqual([]);
});
