import { randomUUID } from "node:crypto";
import { rm } from "node:fs/promises";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import {
  buildServer,
  createWorld,
  expectOneResult,
  handedIn,
  slow,
  until,
  type World,
} from "./testing/world.ts";

let programs: string;
let worlds: World[] = [];
const world = async () => {
  const one = await createWorld(programs);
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
afterAll(() => rm(programs, { recursive: true, force: true }));

describe("a job", () => {
  it(
    "goes on after the laptop was closed three times, without a crash",
    async () => {
      const w = await world();
      const runner = w.startRunner({ agent: "wakes" });
      for (let n = 1; n <= 3; n++) {
        await until(() => w.starts() === n);
        await new Promise((done) => setTimeout(done, 150));
        process.kill(runner.pid, "SIGSTOP");
        await new Promise((done) => setTimeout(done, 900));
        process.kill(runner.pid, "SIGCONT");
      }
      await until(() => handedIn(w) && w.outbox() === 0);
      await runner.close();
      expectOneResult(w, "slept");
      expect(w.job().crashes).toBe(0);
      // The review that follows is not part of it.
      expect(
        w
          .reports()
          .filter((one) => one.jobId === w.job().id)
          .map((one) => one.why),
      ).toEqual(["paused", "paused", "paused", undefined]);
    },
    30_000 * slow,
  );

  it(
    "goes on after the app was closed, without a crash",
    async () => {
      const w = await world();
      const first = w.startRunner({ agent: "long" });
      await until(() => w.starts() === 1);
      await first.close();
      expect(w.left()).toEqual([]);
      expect(w.job()).toMatchObject({ brokeOff: "paused", crashes: 0 });
      expect(w.files(`job/${w.job().id}`)).toContain("made.txt");
      const second = w.startRunner({ agent: "works" });
      await until(() => handedIn(w) && w.outbox() === 0);
      await second.close();
      expectOneResult(w, "closed");
    },
    30_000 * slow,
  );

  it(
    "leaves no process after Stop, and keeps the work on its branch",
    async () => {
      const w = await world();
      const runner = w.startRunner({ agent: "long" });
      await until(() => w.starts() === 1 && w.left().length === 1);
      await w.command("cancel");
      await until(() => w.reports().length === 1);
      expect(w.left()).toEqual([]);
      expect(w.reports()[0]).toMatchObject({
        why: "stopped",
        usage: [{ model: "made-up" }],
      });
      expect(w.job()).toMatchObject({ end: "cancelled", crashes: 0 });
      expect(w.files(`job/${w.job().id}`)).toContain("made.txt");
      expect(w.commits(`work/${w.ticket.id}`)).toEqual([]);
      await runner.close();
      expect(w.starts()).toBe(1);
    },
    30_000 * slow,
  );

  it(
    "stops with Pause and goes on from its last commit with Continue",
    async () => {
      const w = await world();
      const runner = w.startRunner({ agent: "long" });
      await until(() => w.starts() === 1);
      await w.command("pause");
      await until(() => w.job().brokeOff === "paused");
      expect(w.left()).toEqual([]);
      const [commit] = w.commits(`job/${w.job().id}`);
      await new Promise((done) => setTimeout(done, 300));
      expect(w.starts()).toBe(1);
      await w.command("continue");
      await until(() => w.starts() === 2);
      await runner.close();
      expect(w.job()).toMatchObject({ delivery: 2, crashes: 0 });
      expect(w.commits(`job/${w.job().id}`)).toEqual([commit]);
    },
    30_000 * slow,
  );

  it(
    "stops within ten seconds with Pause all, and starts nothing until Continue all",
    async () => {
      const w = await world();
      await w.add();
      await w.post("/organisation", { name: "Acme" }, "PUT");
      const all = (name: string) =>
        w.post(`/commands/${name}`, { commandId: randomUUID() });
      const runner = w.startRunner({
        agent: "long",
        most: 2,
        usualTimes: true,
      });
      await until(() => w.starts() === 2 && w.left().length === 2);
      const began = Date.now();
      await all("pause-all");
      await until(() => w.left().length === 0);
      expect(Date.now() - began).toBeLessThan(10_000);
      await until(
        () => w.reports().filter((one) => one.why === "paused").length === 2,
      );
      // Longer than the runner waits before it asks for work again.
      await new Promise((done) => setTimeout(done, 5000));
      expect(w.starts()).toBe(2);
      await all("continue-all");
      await until(() => w.starts() === 4);
      await runner.close();
      expect(w.reports().filter((one) => one.why === "crashed")).toEqual([]);
      expect(w.jobs().map((job) => job.crashes)).not.toContain(1);
    },
    60_000 * slow,
  );

  it(
    "asks a person after more than three crashes",
    async () => {
      const w = await world();
      const runner = w.startRunner({ agent: "crashes" });
      await until(() => w.cards().length === 1);
      await new Promise((done) => setTimeout(done, 300));
      await runner.close();
      expect(w.starts()).toBe(4);
      expect(w.job()).toMatchObject({ crashes: 4, brokeOff: "crashed" });
      expect(w.cards()[0]?.tried?.map((one) => one.why)).toEqual(
        Array(4).fill("crashed"),
      );
    },
    30_000 * slow,
  );

  it(
    "waits for the answer to a question",
    async () => {
      const w = await world();
      const runner = w.startRunner({ agent: "asks" });
      await until(() => w.cards().length === 1 && w.outbox() === 0);
      await new Promise((done) => setTimeout(done, 300));
      await runner.close();
      expect(w.cards()[0]).toMatchObject({ question: "Which one?" });
      expect(w.starts()).toBe(1);
      expect(w.job()).toMatchObject({ brokeOff: "asked", crashes: 0 });
    },
    30_000 * slow,
  );

  it(
    "asks a person about a protected file, and saves the rest",
    async () => {
      const w = await world();
      const runner = w.startRunner({ agent: "protected" });
      await until(() => w.cards().length === 1 && w.outbox() === 0);
      await runner.close();
      expect(w.cards()[0]?.reason).toContain(".env");
      expect(w.files(`job/${w.job().id}`)).toEqual(["a.txt", "made.txt"]);
    },
    30_000 * slow,
  );

  it(
    "waits when the tool takes no more, and counts no crash",
    async () => {
      const w = await world();
      const runner = w.startRunner({ agent: "refused" });
      await until(() => w.job().delivery === 2);
      await new Promise((done) => setTimeout(done, 300));
      expect(w.starts()).toBe(1);
      expect(w.job().crashes).toBe(0);
      await runner.close();
      expect(w.reports()[0]).toMatchObject({ why: "too_many_requests" });
    },
    30_000 * slow,
  );
});
