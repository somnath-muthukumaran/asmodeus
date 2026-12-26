import { readFileSync } from "node:fs";
import { rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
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

const person = (w: World, ...args: string[]) => w.git("person", ...args);
const read = (w: World, path: string) =>
  readFileSync(join(w.root, "person", path), "utf8");
const waiting = (w: World) =>
  w.cards().filter((card) => card.kind === "accept").length;
const merges = (w: World) =>
  w.jobs().filter((job) => job.id !== w.job().id && job.repositoryId);
const merged = (w: World, count = 1) =>
  w.tickets().filter((t) => t.repositories.every((r) => r.merged)).length ===
  count;
const commitsOnMain = (w: World) =>
  Number(person(w, "rev-list", "--count", "main"));

/** A world whose tickets are built and wait to be accepted. */
async function built(tickets = 1) {
  const w = await createWorld(programs as string);
  worlds.push(w);
  for (let i = 1; i < tickets; i++) await w.add();
  const runner = w.startRunner({ agent: "all" });
  await until(() => waiting(w) === tickets && w.outbox() === 0, 60_000);
  await runner.close();
  return w;
}

/** Work in the folder of the person that is not in Git. */
async function unsaved(w: World) {
  await writeFile(join(w.root, "person/a.txt"), "changed by me\n");
  await writeFile(join(w.root, "person/mine.txt"), "new\n");
  await writeFile(join(w.root, "person/staged.txt"), "staged\n");
  person(w, "add", "staged.txt");
  await writeFile(join(w.root, "person/staged.txt"), "and more\n");
  return () => {
    expect(read(w, "a.txt")).toBe("changed by me\n");
    expect(read(w, "mine.txt")).toBe("new\n");
    expect(read(w, "staged.txt")).toBe("and more\n");
    expect(person(w, "show", ":staged.txt")).toBe("staged");
    expect(person(w, "status", "--porcelain").split("\n").sort()).toEqual([
      "?? mine.txt",
      "AM staged.txt",
      "M a.txt",
    ]);
  };
}

describe("a merge", () => {
  runs(
    "of three tickets accepted at once tests each against the main it lands on",
    async () => {
      const w = await built(3);
      const runner = w.startRunner({
        agent: "none",
        commands: { test: "ls made-* | wc -l > seen" },
      });
      await w.accept();
      await until(() => merged(w, 3) && w.outbox() === 0, 60_000);
      await runner.close();
      const seen = w.record().filter((line) => line.startsWith("tested "));
      expect(seen.map((line) => line.slice(7).trim())).toEqual(["1", "2", "3"]);
      expect(commitsOnMain(w)).toBe(4);
      expect(person(w, "status", "--porcelain")).toBe("");
    },
    120_000 * slow,
  );

  runs(
    "that fails its tests leaves main, and says why",
    async () => {
      const w = await built();
      const before = person(w, "rev-parse", "main");
      const runner = w.startRunner({
        agent: "none",
        commands: { test: "echo broken; exit 3" },
      });
      await w.accept();
      await until(() => merges(w)[0]?.end === "handed_in" && w.outbox() === 0);
      await runner.close();
      expect(person(w, "rev-parse", "main")).toBe(before);
      const report = w
        .reports()
        .find(
          (one) =>
            "checks" in one &&
            one.jobId !== w.job().id &&
            (one.checks as object[]).length > 0,
        ) as unknown as {
        commit?: string;
        checks: { check: string; outcome: string; failure: { log: string } }[];
      };
      expect(report.commit).toBeUndefined();
      expect(report.checks).toMatchObject([
        { check: "Tests on main", outcome: "failed" },
      ]);
      expect(report.checks[0]?.failure.log).toContain("broken");
    },
    60_000 * slow,
  );

  runs(
    "is ended at once by a pause, and main does not move",
    async () => {
      const w = await built();
      const before = person(w, "rev-parse", "main");
      const runner = w.startRunner({
        agent: "none",
        commands: { test: "sleep 60" },
      });
      await w.accept();
      await until(() => w.record().includes("planned"));
      await w.command("pause");
      await until(() => w.reports().some((one) => one.why === "paused"));
      await runner.close();
      expect(person(w, "rev-parse", "main")).toBe(before);
      expect(w.record()).not.toContain("main moved");
    },
    60_000 * slow,
  );

  it(
    "makes a card when a file of the person is in the way",
    async () => {
      const w = await built();
      const before = person(w, "rev-parse", "main");
      const path = `made-${w.ticket.id}.txt`;
      await writeFile(join(w.root, "person", path), "mine\n");
      const runner = w.startRunner({ agent: "none" });
      await w.accept();
      await until(() => w.cards().some((card) => card.kind !== "accept"));
      await runner.close();
      expect(person(w, "rev-parse", "main")).toBe(before);
      expect(read(w, path)).toBe("mine\n");
      expect(JSON.stringify(w.cards())).toContain("not saved in Git");
    },
    60_000 * slow,
  );

  runs(
    "tests joined copies again",
    async () => {
      const w = await createWorld(programs as string);
      worlds.push(w);
      const runner = w.startRunner({
        agent: "works",
        otherCopy: { repository: w.repository, item: w.ticket.id },
        // Each copy is right alone, and the two together are not.
        commands: { test: "test ! -f other.txt || test ! -f made.txt" },
      });
      await until(() => handedIn(w) && w.outbox() === 0);
      await runner.close();
      expect(w.files(`work/${w.ticket.id}`)).toEqual([
        "a.txt",
        "made.txt",
        "other.txt",
      ]);
      const report = w.reports()[0] as unknown as { checks: object[] };
      expect(report.checks).toMatchObject([
        { check: "Tests on the joined parts", outcome: "failed" },
      ]);
    },
    60_000 * slow,
  );

  // The first merge after a yes, with the runner killed at every step of it.
  for (const work of ["a clean folder", "unsaved work"])
    it(
      `survives a kill at every step, with ${work}`,
      async () => {
        const names: string[] = [];
        const one = async (killAt: number) => {
          const w = await built();
          const check =
            work === "unsaved work" ? await unsaved(w) : () => undefined;
          const old = person(w, "rev-parse", "main");
          await w.accept();
          const first = w.startRunner({ agent: "none", killAt });
          const killed = () =>
            w
              .record()
              .find((line) => line.startsWith("killed "))
              ?.slice(7);
          await until(() => killed() || (merged(w) && w.outbox() === 0));
          const step = killed();
          if (!step) {
            await first.close();
            return false;
          }
          await first.ended;
          names.push(step);
          const name = `${killAt} ${step}`;
          // The old or the new commit, and the ticket never says more than main.
          const main = person(w, "rev-parse", "main");
          if (main === old) expect(merged(w), name).toBe(false);
          else expect(person(w, "rev-parse", "main^"), name).toBe(old);
          const second = w.startRunner({ agent: "none" });
          await until(() => merged(w) && w.outbox() === 0);
          await second.close();
          expect(commitsOnMain(w), name).toBe(2);
          expect(w.commits(`work/${w.ticket.id}`), name).toHaveLength(1);
          expect(merges(w)[0], name).toMatchObject({
            resultCommit: person(w, "rev-parse", "main"),
          });
          expect(read(w, `made-${w.ticket.id}.txt`), name).toBe("made\n");
          if (work === "a clean folder")
            expect(person(w, "status", "--porcelain"), name).toBe("");
          check();
          return true;
        };
        for (let first = 1; ; first += 4) {
          const all = await Promise.allSettled(
            [0, 1, 2, 3].map((more) => one(first + more)),
          );
          for (const result of all)
            if (result.status === "rejected") throw result.reason;
          if (all.some((r) => r.status === "fulfilled" && !r.value)) break;
          expect(first).toBeLessThan(60);
        }
        for (const step of [
          "job taken",
          "planned",
          "tested",
          "main moved",
          "files updated",
          "merge ready",
          "saved",
          "server answered",
        ])
          expect(names).toContain(step);
      },
      300_000 * slow,
    );
});
