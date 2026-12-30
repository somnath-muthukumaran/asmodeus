// An idea from its start to its tickets, with the plug pulled in every stage.
import { rm } from "node:fs/promises";
import { afterAll, afterEach, beforeAll, expect, it } from "vitest";
import {
  buildServer,
  createWorld,
  everyStep,
  killedAt,
  slow,
  until,
  type World,
} from "./testing/world.ts";

let programs: string;
let worlds: World[] = [];
beforeAll(async () => {
  programs = await buildServer();
}, 120_000 * slow);
afterEach(async () => {
  await Promise.all(worlds.map((one) => one.close()));
  worlds = [];
});
afterAll(() => rm(programs, { recursive: true, force: true }));

const stages = ["discovery", "prd", "map", "screens", "slicing"];
const documents = ["brief", "requirements", "screen_map", "screen", "split"];

/** Says yes to what waits, as a person does, until the split has its yes. */
async function toTickets(w: World) {
  let asking = false;
  await until(() => {
    if (!asking && w.cards().length) {
      asking = true;
      // Without a server there is no answer, and the person tries again.
      w.yes()
        .catch(() => {})
        .finally(() => {
          asking = false;
        });
    }
    return !asking && w.idea()?.state === "done" && w.outbox() === 0;
  }, 60_000);
}

it(
  "goes on from the last saved document after a stop in each stage",
  async () => {
    await everyStep(
      async (one) => {
        const w = await createWorld(programs, { idea: true });
        worlds.push(w);
        const name = "list" in one ? "without a stop" : one.killAt;
        let runner = w.startRunner({ agent: "all", ...one });
        const done = toTickets(w);
        if (!("list" in one)) {
          await until(() => killedAt(w), 60_000);
          await runner.ended;
          runner = w.startRunner({ agent: "all" });
        }
        await done;
        await runner.close();

        // Each stage ran once, and only the job that was cut off came again.
        expect(
          w
            .runs()
            .map((run) => run.stage)
            .sort(),
          name,
        ).toEqual([...stages].sort());
        const jobs = w.jobs();
        expect(jobs, name).toHaveLength(2 * stages.length);
        expect(
          jobs.reduce((all, job) => all + job.delivery, 0),
          name,
        ).toBeLessThanOrEqual(jobs.length + ("list" in one ? 0 : 1));
        expect(w.starts(), name).toBeLessThanOrEqual(
          jobs.length + ("list" in one ? 0 : 1),
        );
        // What was written before the stop is there once, as it was.
        const kept = w
          .documents()
          .filter((one) => documents.includes(one.type));
        expect(kept.map((one) => one.type).sort(), name).toEqual(
          [...documents].sort(),
        );
        for (const one of kept) {
          expect([one.content, one.version, one.state], name).toEqual([
            `Written in ${stages[documents.indexOf(one.type)]}`,
            1,
            "signed",
          ]);
        }
        expect(
          w.tickets().filter((t) => t.ideaId),
          name,
        ).toHaveLength(1);
        expect(w.left(), name).toEqual([]);
        return w;
      },
      // Each of the ten jobs is cut off at its start, and when its result is ready.
      Array.from({ length: 10 }, (_, i) => [
        `agent started ${i + 1}`,
        `server answered ${i + 1}`,
      ]).flat(),
    );
  },
  400_000 * slow,
);
