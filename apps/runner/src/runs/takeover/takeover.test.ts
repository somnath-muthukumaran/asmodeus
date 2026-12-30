import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { mkdir, rename, rm } from "node:fs/promises";
import { join } from "node:path";
import type { RunList } from "@asmodeus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import {
  buildServer,
  createWorld,
  handedIn,
  killedAt,
  slow,
  until,
  type World,
} from "../../jobs/testing/world.ts";
import { programFor } from "./open.ts";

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

const hand = (w: World) => w.job().byHand;
const opened = (w: World) =>
  w
    .record()
    .filter((line) => line.startsWith("opened "))
    .map((line) => line.split(" ").slice(2).join(" "));
/** A person has the job, and its folder is open. */
async function taken(
  w: World,
  told: Parameters<World["startRunner"]>[0] = { agent: "long" },
) {
  const runner = w.startRunner(told);
  await until(() => w.starts() === 1);
  await w.onJob("take-over", { where: "folder", atOnce: true });
  await until(() => hand(w)?.state === "open");
  const folder = opened(w)[0] as string;
  return {
    runner,
    folder,
    write: (name: string, text: string) =>
      writeFileSync(join(folder, name), text),
    /** Ends the agent that never ends, and lets one work that does. */
    async another(more: Parameters<World["startRunner"]>[0]) {
      await runner.close();
      return w.startRunner(more);
    },
  };
}
const files = (w: World) =>
  hand(w)?.files.map((one) => `${one.how} ${one.path}`);
const content = (w: World, branch: string, path: string) =>
  w.git(
    `runner/repositories/${w.repository}.git`,
    "show",
    `refs/heads/${branch}:${path}`,
  );

describe("taking over", () => {
  it(
    "waits for the end of the step, and shows what the agent does until then",
    async () => {
      const w = await world();
      const runner = w.startRunner({ agent: "steps" });
      await until(() => w.record().includes("did 1"));
      const list = async () => {
        const response = await fetch(`${w.url}/runs`, {
          headers: {
            Authorization: `Bearer ${readFileSync(join(w.root, "server/session"), "utf8").trim()}`,
          },
        });
        return (await response.json()) as RunList;
      };
      const [row] = (await list()).runs;
      expect(row).toMatchObject({ state: "working", priceNotKnown: true });
      expect(row?.doing).toMatch(/^Runs step \d+$/);
      await w.onJob("take-over", { where: "folder" });
      await until(() => hand(w)?.state === "open");
      const did = w.record().filter((line) => line.startsWith("did ")).length;
      // Its programs have ended, and what it wrote is in the folder.
      expect(w.left()).toEqual([]);
      expect(w.job()).toMatchObject({ brokeOff: "taken_over", crashes: 0 });
      expect(existsSync(join(opened(w)[0] as string, "made.txt"))).toBe(true);
      await new Promise((done) => setTimeout(done, 600));
      expect(w.record().filter((line) => line.startsWith("did "))).toHaveLength(
        did,
      );
      expect(w.starts()).toBe(1);
      await runner.close();
    },
    30_000 * slow,
  );

  it(
    "says which files changed, saves them, and the agent goes on from there",
    async () => {
      const w = await world();
      const t = await taken(w);
      expect(files(w)).toEqual([]);
      t.write("a.txt", "mine\n");
      t.write("AGENTS.md", "x");
      t.write(".DS_Store", "x");
      await until(() => files(w)?.length === 2);
      expect(hand(w)?.files).toMatchObject([
        { path: "AGENTS.md", how: "added", protected: true },
        { path: "a.txt", how: "changed", protected: false },
      ]);
      await rm(join(t.folder, "AGENTS.md"));
      await until(() => files(w)?.join() === "changed a.txt");
      // The app is closed and opened again: nothing is lost, and no second window.
      const next = await t.another({ agent: "works" });
      await until(() => w.record().filter((l) => l === "ready").length === 2);
      t.write("a.txt", "mine, later\n");
      await w.onJob("hand-back", { next: "go_on", note: "Look at a.txt" });
      await until(() => handedIn(w) && w.outbox() === 0);
      expect(opened(w)).toHaveLength(1);
      expect(w.job()).toMatchObject({ delivery: 2, crashes: 0 });
      expect(w.job().messages).toMatchObject([{ text: "Look at a.txt" }]);
      expect(content(w, `job/${w.job().id}`, "a.txt")).toBe("mine, later");
      expect(w.tickets()[0]?.codeAuthorIds).toHaveLength(1);
      // The folder of the person stays for a while.
      expect(readFileSync(join(t.folder, "a.txt"), "utf8")).toBe(
        "mine, later\n",
      );
      await next.close();
    },
    40_000 * slow,
  );

  it(
    "loses nothing when the runner is killed at any step",
    async () => {
      const steps = [
        "files written",
        "folder there",
        "open told",
        "files told",
        "save known",
        "branch moved",
        "given back",
      ];
      await Promise.all(
        steps.map(async (step) => {
          const w = await world();
          const killed = w.startRunner({
            agent: "long",
            killAt: `hand: ${step} 1`,
          });
          await until(() => w.starts() === 1);
          await w.onJob("take-over", { where: "folder", atOnce: true });
          let next: typeof killed | undefined;
          // One that ends its work, as soon as the first one was killed.
          const follow = killed.ended.then(() => {
            next = w.startRunner({ agent: "works" });
          });
          await until(() => hand(w)?.state === "open" && opened(w).length);
          writeFileSync(join(opened(w).at(-1) as string, "a.txt"), "mine\n");
          await until(() => files(w)?.join() === "changed a.txt");
          await w.onJob("hand-back", { next: "go_on" });
          await until(() => handedIn(w) && w.outbox() === 0, 30_000);
          await follow;
          expect(killedAt(w), step).toBe(`hand: ${step}`);
          expect(content(w, `job/${w.job().id}`, "a.txt"), step).toBe("mine");
          expect(w.job().crashes, step).toBe(0);
          await next?.close();
        }),
      );
    },
    90_000 * slow,
  );

  it(
    "keeps what a person changed in a test that the agent may not change",
    async () => {
      const w = await world();
      const t = await taken(w, { agent: "cheats", turn: 60_000 });
      expect(existsSync(join(t.folder, "test.txt"))).toBe(true);
      t.write("test.txt", "by hand\n");
      await until(() => files(w)?.join() === "changed test.txt");
      const next = await t.another({ agent: "cheats" });
      await w.onJob("hand-back", { next: "go_on" });
      await until(() => handedIn(w) && w.outbox() === 0);
      expect(content(w, `job/${w.job().id}`, "test.txt")).toBe("by hand");
      await next.close();
    },
    40_000 * slow,
  );

  it(
    "finishes a task with a failing test only with a reason, without an agent",
    async () => {
      const w = await world();
      // It passes at the start, so the person broke it.
      const test =
        "grep -q one a.txt || { echo 'not ok 1 - pays in parts'; exit 1; }";
      const t = await taken(w, { agent: "long", commands: { test } });
      t.write("a.txt", "mine\n");
      await until(() => files(w)?.length === 1);
      await w.onJob("test-by-hand");
      await until(() => hand(w)?.tests?.outcome === "failed");
      expect(hand(w)?.tests?.failed).toEqual(["pays in parts"]);
      await expect(w.onJob("hand-back", { next: "finished" })).rejects.toThrow(
        "Say why",
      );
      await w.onJob("hand-back", { next: "finished", reason: "It is old" });
      await until(() => handedIn(w) && w.outbox() === 0);
      expect(w.starts()).toBe(1);
      const [result] = w.reports().filter((one) => "handover" in one);
      expect(JSON.stringify(result)).toContain("It is old");
      expect(content(w, `work/${w.ticket.id}`, "a.txt")).toBe("mine");
      expect(w.tickets()[0]?.state).toBe("in_review");
      await t.runner.close();
    },
    60_000 * slow,
  );

  it(
    "says that a program could not be opened, and where the files are",
    async () => {
      const w = await world();
      const runner = w.startRunner({ agent: "long" });
      await until(() => w.starts() === 1);
      await w.onJob("take-over", { where: "editor", atOnce: true });
      await until(() => hand(w)?.problem);
      expect(hand(w)).toMatchObject({ state: "open", opens: 1 });
      await w.onJob("take-over", { where: "terminal" });
      await until(() => opened(w).length === 2);
      await until(() => !hand(w)?.problem);
      await runner.close();
    },
    30_000 * slow,
  );

  it(
    "never saves a deleted folder or one that Git cannot save",
    async () => {
      const w = await world();
      const t = await taken(w);
      await mkdir(join(t.folder, "sub/.git"), { recursive: true });
      await mkdir(join(t.folder, "sub/.git/objects"), { recursive: true });
      await mkdir(join(t.folder, "sub/.git/refs"), { recursive: true });
      t.write("sub/.git/HEAD", "ref: refs/heads/main\n");
      t.write("sub/one.txt", "1");
      await w.onJob("hand-back", { next: "go_on" });
      await until(() => hand(w)?.problem?.includes("sub"));
      expect(hand(w)?.state).toBe("open");
      await rename(t.folder, `${t.folder}-away`);
      await until(() => hand(w)?.problem?.includes("deleted"));
      expect(existsSync(join(t.folder, "a.txt"))).toBe(true);
      expect(w.commits(`job/${w.job().id}`)).toHaveLength(1);
      await t.runner.close();
    },
    30_000 * slow,
  );
});

it("opens a folder without a shell, and nothing on an unknown computer", () => {
  expect(programFor("terminal", "/a b", "darwin")).toEqual([
    "open",
    ["-a", "Terminal", "/a b"],
  ]);
  expect(programFor("editor", "/a", "linux")).toEqual(["code", ["/a"]]);
  expect(programFor("folder", "/a", "aix")).toBeUndefined();
});
