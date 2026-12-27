// One ticket from its start to main, with the plug pulled at every step of it.
import { readFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { spaceReady } from "../sandbox/ready.ts";
import {
  buildServer,
  createWorld,
  everyStep,
  killedAt,
  listed,
  slow,
  until,
  type World,
} from "./testing/world.ts";

// Commands only run in a closed space, which is not possible everywhere.
const { ready } = await spaceReady();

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

const main = (w: World) => w.git("person", "rev-parse", "main");
const inMain = (w: World) =>
  w.tickets().every((t) => t.repositories.every((r) => r.merged)) &&
  w.outbox() === 0 &&
  w.jobs().every((job) => job.end);

/** What a whole ticket leaves, however often something stopped. */
function expectWhole(w: World, old: string, name: string) {
  const file = `made-${w.ticket.id}.txt`;
  // In main once, and the folder of the person shows it.
  expect(w.git("person", "rev-list", "--count", "main"), name).toBe("2");
  expect(w.git("person", "rev-parse", "main^"), name).toBe(old);
  expect(w.git("person", "status", "--porcelain"), name).toBe("");
  expect(readFileSync(join(w.root, "person", file), "utf8"), name).toBe(
    "made\n",
  );
  expect(w.commits(`work/${w.ticket.id}`), name).toEqual([
    w.job().resultCommit,
  ]);
  // Each piece of work was handed in, and each answer counted once.
  const jobs = w.jobs();
  expect(
    jobs.map((job) => job.end),
    name,
  ).toEqual(jobs.map(() => "handed_in"));
  const reports = w.reports().filter((one) => "handover" in one);
  expect(reports.map((one) => one.jobId).sort(), name).toEqual(
    jobs.map((job) => job.id).sort(),
  );
  const accepts = w.decisions().filter((card) => card.kind === "accept");
  expect(accepts, name).toHaveLength(1);
  expect(w.cards(), name).toEqual([]);
  expect(w.left(), name).toEqual([]);
}

/** Goes on until the ticket is in main. Says yes once, as a person does. */
async function toMain(w: World, going: () => boolean = () => true) {
  const old = main(w);
  let asked = false;
  let asking = false;
  await until(() => {
    if (!going()) return false;
    // Nothing lands before a person has said yes.
    if (!asked) expect(main(w)).toBe(old);
    if (!asking && w.cards().some((card) => card.kind === "accept")) {
      asked = asking = true;
      // Without a server there is no answer, and the person tries again.
      w.accept()
        .catch(() => {})
        .finally(() => {
          asking = false;
        });
    }
    return !asking && inMain(w);
  }, 60_000);
}

const told = {
  agent: "all" as const,
  ...(ready ? { commands: { test: "ls made-*" } } : {}),
};
const world = async () => {
  const w = await createWorld(programs);
  worlds.push(w);
  return w;
};

describe("a whole ticket survives a stop at every step", () => {
  let steps: string[] = [];
  let agents = 0;
  beforeAll(async () => {
    const w = await createWorld(programs);
    try {
      const old = main(w);
      const runner = w.startRunner({ ...told, list: true });
      await toMain(w);
      // The last step is noted just after its write.
      const count = (step: string) =>
        listed(w).filter((one) => one.startsWith(step)).length;
      await until(() => count("on the disk") === count("before the disk"));
      await runner.close();
      expectWhole(w, old, "without a stop");
      agents = w.jobs().length - 1;
      expect(w.starts()).toBe(agents);
      steps = listed(w);
    } finally {
      await w.close();
    }
  }, 120_000 * slow);

  it("which is the work of each agent, and then the merge", () => {
    expect(agents).toBeGreaterThanOrEqual(2);
    expect(steps).toEqual(
      expect.arrayContaining([
        `job taken ${agents + 1}`,
        `agent started ${agents}`,
        `server answered ${agents + 1}`,
        "saved 1",
        "joined 1",
        ...(ready ? ["proved 1", "tested 1"] : []),
        "planned 1",
        "main moved 1",
        "files updated 1",
        "merge ready 1",
      ]),
    );
  });

  const stop = async (what: string, killAt: string) => {
    const w = await world();
    const old = main(w);
    const name = `${what}, ${killAt}`;
    let runner = w.startRunner({
      ...told,
      killAt,
      ...(what === "the runner" ? {} : { killServer: w.serverPid }),
      ...(what === "the computer" ? { killAll: true } : {}),
    });
    let back = false;
    const restart = (async () => {
      await until(() => killedAt(w), 60_000);
      if (what !== "the server") await runner.ended;
      if (what !== "the runner") await w.serverEnded();
      // The runner may be there before the server is.
      if (what !== "the server") runner = w.startRunner(told);
      if (what !== "the runner") await w.restartServer();
      back = true;
    })();
    await Promise.all([
      restart,
      // The last write puts the ticket in main, and only then its step is
      // noted. A step that never comes would leave a hole: restart fails then.
      toMain(w, () => back || !killedAt(w)),
    ]);
    // The last steps come when the ticket is in main already.
    await until(() => inMain(w));
    await runner.close();
    expectWhole(w, old, name);
    // At most the work that was cut off is paid for again.
    const more = w.starts() - agents;
    expect(more, name).toBeGreaterThanOrEqual(0);
    expect(more, name).toBeLessThanOrEqual(what === "the server" ? 0 : 1);
    return w;
  };

  it.each(["the runner", "the server", "the computer"])(
    "of %s",
    async (what) => {
      await everyStep(async (told) => {
        if ("list" in told) throw new Error("The steps are known.");
        return stop(what, told.killAt);
      }, steps);
    },
    400_000 * slow,
  );
});
