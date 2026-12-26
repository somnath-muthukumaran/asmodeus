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

/** Does the same for every step, several at a time, until there are no more. */
async function everyStep(one: (step: number) => Promise<string | undefined>) {
  const names: string[] = [];
  for (let first = 1; ; first += 6) {
    // All of them end before the first problem counts, so that none is left.
    const all = await Promise.allSettled(
      [0, 1, 2, 3, 4, 5].map((more) => one(first + more)),
    );
    const found = all.map((result) => {
      if (result.status === "rejected") throw result.reason;
      return result.value;
    });
    for (const name of found) if (name) names.push(name);
    if (found.includes(undefined)) return names;
    if (first > 200) throw new Error("The steps do not end.");
  }
}
const killedAt = (w: World) =>
  w
    .record()
    .find((line) => line.startsWith("killed "))
    ?.slice(7);

describe("pulling the plug", () => {
  it(
    "of the runner at every step loses nothing and does nothing twice",
    async () => {
      const steps = await everyStep(async (killAt) => {
        const w = await world();
        const first = w.startRunner({ agent: "works", killAt });
        await until(() => killedAt(w) || (handedIn(w) && w.outbox() === 0));
        const step = killedAt(w);
        if (!step) {
          await first.close();
          return undefined;
        }
        await first.ended;
        const saved = JSON.stringify(w.savedResult());
        const paid = w.starts();
        const second = w.startRunner({ agent: "works" });
        await until(() => handedIn(w) && w.outbox() === 0);
        await second.close();
        const name = `${killAt} ${step}`;
        expectOneResult(w, name);
        expect(w.job().crashes, name).toBeLessThanOrEqual(1);
        // A result that was on the disk is never paid for again.
        expect(w.starts(), name).toBe(saved === "true" ? paid : paid + 1);
        return step;
      });
      for (const step of [
        "job taken",
        "folders made",
        "agent started",
        "agent ready",
        "agent closed",
        "saved",
        "joined",
        "server answered",
        "ticket moved",
      ])
        expect(steps).toContain(step);
    },
    120_000 * slow,
  );

  it(
    "of the server at every step loses nothing and counts no crash",
    async () => {
      await everyStep(async (killAt) => {
        const w = await world();
        const runner = w.startRunner({
          agent: "works",
          killAt,
          killServer: w.serverPid,
        });
        await until(() => killedAt(w) || (handedIn(w) && w.outbox() === 0));
        const step = killedAt(w);
        if (step) {
          await w.serverEnded();
          await w.restartServer();
        }
        await until(() => handedIn(w) && w.outbox() === 0);
        await runner.close();
        const name = `${killAt} ${step}`;
        expectOneResult(w, name);
        expect(w.starts(), name).toBe(1);
        expect(w.job().crashes, name).toBe(0);
        return step;
      });
    },
    120_000 * slow,
  );
});
