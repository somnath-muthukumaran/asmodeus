// The proof inside the runner, with a real server and a made-up agent.
import { readFile, rm } from "node:fs/promises";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { spaceReady } from "../sandbox/ready.ts";
import {
  buildServer,
  createWorld,
  handedIn,
  slow,
  until,
  type World,
} from "./testing/world.ts";

// Commands only run in a closed space, which is not possible everywhere.
const ready = await spaceReady();
const runs = it.skipIf(!ready.ready);

let programs: string | undefined;
let worlds: World[] = [];
const world = async () => {
  const one = await createWorld(programs as string);
  worlds.push(one);
  return one;
};
beforeAll(async () => {
  programs = await buildServer();
}, 120_000 * slow);
afterEach(async () => {
  await Promise.all(worlds.map((one) => one.close()));
  worlds = [];
});
afterAll(async () => {
  if (programs) await rm(programs, { recursive: true, force: true });
});

const builds = (w: World) =>
  w.jobs().filter((job) => job.repositoryId !== undefined);
const told = (w: World) =>
  w.record().filter((line) => line.startsWith("told "));
const say = async (w: World, text: string) => {
  const session = await readFile(`${w.root}/server/session`, "utf8");
  const response = await fetch(`${w.url}/jobs/${w.job().id}/messages`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${session.trim()}`,
    },
    body: JSON.stringify({ text }),
  });
  expect(response.status).toBe(200);
};
const read = (w: World) => w.job().messages?.map((m) => !!m.readAt);

describe("a proof", () => {
  runs(
    "runs beside other work",
    async () => {
      const w = await world();
      await w.add();
      const runner = w.startRunner({
        agent: "all",
        most: 3,
        commands: { test: "sleep 8" },
      });
      // Both are built while the tests of the first still run.
      await until(() => w.starts() >= 2);
      expect(w.record()).not.toContain("proved");
      await until(
        () => builds(w).filter((j) => j.end === "handed_in").length >= 2,
        60_000,
      );
      await runner.close();
    },
    90_000 * slow,
  );

  runs(
    "is ended by a pause, and the work stays on its branch",
    async () => {
      const w = await world();
      const runner = w.startRunner({
        agent: "works",
        commands: { test: "sleep 60" },
      });
      await until(() => w.record().includes("joined"));
      await w.command("pause");
      await until(() => w.reports().some((one) => one.why === "paused"));
      await until(() => w.outbox() === 0);
      await runner.close();
      expect(w.record()).not.toContain("proved");
      expect(w.commits(`work/${w.ticket.id}`)).toEqual([]);
      expect(w.files(`job/${w.job().id}`)).toContain("made.txt");
      expect(w.job().crashes).toBe(0);
    },
    60_000 * slow,
  );

  runs(
    "is ended by the close of the app, and done again after the next start",
    async () => {
      const w = await world();
      const first = w.startRunner({
        agent: "works",
        commands: { test: "sleep 60" },
      });
      await until(() => w.record().includes("joined"));
      await first.close();
      expect(w.outbox()).toBe(1);
      const second = w.startRunner({
        agent: "works",
        commands: { test: "true" },
      });
      await until(() => handedIn(w) && w.outbox() === 0);
      await second.close();
      expect(w.starts()).toBe(1);
      const report = w.reports()[0] as unknown as { testRuns: object[] };
      expect(report.testRuns).toMatchObject([{ outcome: "passed" }]);
    },
    60_000 * slow,
  );
});

describe("a message of a person", () => {
  it(
    "is read at the next checkpoint, in the same chat, and once",
    async () => {
      const w = await world();
      const runner = w.startRunner({ agent: "long", checkpoint: 1500 });
      await until(() => w.starts() === 1);
      await say(w, "Use the blue one");
      await until(() => handedIn(w) && w.outbox() === 0);
      await runner.close();
      expect(told(w)).toHaveLength(1);
      expect(told(w)[0]).toContain("Use the blue one");
      expect(told(w)[0]).toContain("Go on with your work.");
      expect(w.starts()).toBe(1);
      expect(read(w)).toEqual([true]);
    },
    60_000 * slow,
  );

  it(
    "is given at the end of a turn, before the result is read",
    async () => {
      const w = await world();
      const runner = w.startRunner({ agent: "works", turn: 2000 });
      await until(() => w.starts() === 1);
      await say(w, "One more thing");
      await until(() => handedIn(w) && w.outbox() === 0);
      await runner.close();
      expect(told(w)).toHaveLength(1);
      expect(told(w)[0]).toContain("One more thing");
      expect(read(w)).toEqual([true]);
    },
    60_000 * slow,
  );
});
