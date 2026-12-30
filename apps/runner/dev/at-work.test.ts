import type { ByHand, Job, JobsByHand, RunList } from "@asmodeus/contracts";
import { afterEach, expect, test, vi } from "vitest";
import { createAtWork, noFolder, type SampleServer } from "./at-work.ts";

let stop: (() => Promise<void>) | undefined;
afterEach(async () => {
  await stop?.();
  stop = undefined;
});

const run = {
  jobId: "j1",
  stage: "build",
  size: "standard",
  state: "working",
  computer: "A computer",
};
const list = (one: object) => ({ runs: [{ ...run, ...one }] }) as RunList;

function made(hand?: Partial<ByHand>) {
  const byHand = hand && {
    personId: "p1",
    since: "2026-03-03T10:00:00Z",
    where: "terminal",
    opens: 1,
    files: [],
    ...hand,
  };
  const job = { id: "j1", delivery: 1, byHand } as unknown as Job;
  const server = {
    runs: vi.fn(async () =>
      list(byHand ? { byHand, state: "with_person" } : {}),
    ),
    renew: vi.fn(async () => ({ job, paused: false })),
    report: vi.fn(async () => ({}) as never),
    byHand: vi.fn(async () => [{ job }] as JobsByHand["jobs"]),
    reportByHand: vi.fn(async () => ({ job })),
    take: vi.fn(async () => undefined),
  } satisfies SampleServer;
  const one = createAtWork({
    server,
    log: (text) => {
      throw new Error(text);
    },
    every: 5,
    step: 20,
  });
  stop = one.close;
  return server;
}

test("a run that works says what it does", async () => {
  const server = made();
  await vi.waitFor(() => expect(server.renew).toHaveBeenCalled());
  expect(server.renew.mock.calls[0]).toEqual([
    "j1",
    1,
    "sample",
    undefined,
    expect.objectContaining({ doing: expect.any(String) }),
  ]);
  expect(server.byHand).not.toHaveBeenCalled();
});

test("the agent stops for a person, after its step", async () => {
  const server = made({ state: "stopping" });
  await vi.waitFor(() => expect(server.report).toHaveBeenCalled());
  expect(server.report.mock.calls[0]).toMatchObject([
    { send: "broke-off", body: { why: "taken_over", delivery: 1 } },
  ]);
  expect(server.renew).not.toHaveBeenCalled();
});

test("it says that no folder opens, and makes up files", async () => {
  const server = made({ state: "open" });
  await vi.waitFor(() =>
    expect(server.reportByHand).toHaveBeenCalledWith("j1", {
      files: expect.arrayContaining([
        expect.objectContaining({ how: "changed" }),
      ]),
    }),
  );
  expect(server.reportByHand.mock.calls[0]).toEqual([
    "j1",
    { opened: 1, problem: noFolder },
  ]);
});

test("it saves what is handed back", async () => {
  const server = made({ state: "handing_back" });
  await vi.waitFor(() =>
    expect(server.reportByHand).toHaveBeenCalledWith("j1", { saved: true }),
  );
  expect(server.take).toHaveBeenCalledWith("A computer", []);
});
