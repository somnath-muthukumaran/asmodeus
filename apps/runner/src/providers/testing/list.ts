// The one list of things every tool has to do.
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startRun } from "../run.ts";
import type { Run, Step } from "../types.ts";
import {
  alive,
  createWorld,
  installed,
  type Kind,
  kinds,
  modelOf,
  otherModelOf,
  pidFrom,
  until,
  type World,
} from "./harness.ts";
import { markers, plantMarkers, ranByItself } from "./markers.ts";

export async function theList(kind: Kind) {
  const there = kind === "pretend" || (await installed(kind)) !== undefined;
  const title = there
    ? `${kind}, with a made-up model`
    : `${kind} is not installed on this computer: NOT TESTED`;

  describe.skipIf(!there)(title, () => {
    let world: World;
    let run: Run;
    let folder: string;
    const live: Step[] = [];

    beforeAll(async () => {
      world = await createWorld(kind);
      const place = await world.newPlace();
      folder = place.folder;
      await plantMarkers(folder);
      world.model.script = "echo hello; echo changed > made.txt";
      run = await startRun(world.around, {
        tool: world.tool,
        model: modelOf(world.tool),
        size: "small",
        ...place,
        text: "do the task",
      });
      run.onStep((step) => live.push(step));
      await run.finished;
    }, 40_000);
    afterAll(async () => {
      await run?.close();
      world?.model.close();
    });

    it("runs a command, changes a file and finishes", async () => {
      await expect(run.finished).resolves.toEqual({ outcome: "done" });
      const steps = await run.steps();
      expect(steps.map((step) => step.cursor)).toEqual(
        steps.map((_, i) => i + 1),
      );
      expect(steps).toContainEqual(
        expect.objectContaining({
          type: "command",
          command: world.model.script,
          status: "done",
          output: expect.stringContaining("hello"),
        }),
      );
      expect(steps.at(-1)).toMatchObject({ type: "end", outcome: "done" });
      expect(kinds(steps)).toContain("text");
      await expect(readFile(join(folder, "made.txt"), "utf8")).resolves.toBe(
        "changed\n",
      );
    });

    it("measures the run", () => {
      const usage = run.usage();
      expect(usage).toMatchObject({
        provider: world.tool,
        model: modelOf(world.tool),
        size: "small",
        coveredByPlan: false,
      });
      // Two requests or more, each with a multiple of 100 without the cache.
      expect(usage?.input).toBeGreaterThanOrEqual(200);
      expect((usage?.input ?? 1) % 100).toBe(0);
      expect(usage?.cacheRead).toBeGreaterThanOrEqual(40);
      expect(usage?.output).toBeGreaterThanOrEqual(14);
      expect(usage).not.toHaveProperty("cacheWrite");
      if (world.tool === "claude") {
        expect(usage?.howKnown).toBe("reported");
        expect(usage?.usd).toBeGreaterThan(0);
      } else {
        expect(usage?.howKnown).toBe("not_known");
        expect(usage).not.toHaveProperty("usd");
      }
    });

    it("loads nothing of the repository and runs nothing of it", async () => {
      const seen = world.model.requests.join("\n");
      expect(seen).toContain("do the task");
      expect(markers.filter((mark) => seen.includes(mark))).toEqual([]);
      expect(await ranByItself(folder)).toEqual([]);
    });

    it("stops a command and its child", async () => {
      world.model.script =
        "sleep 60 & echo $! > child.pid; echo $$ > shell.pid; sleep 60";
      await run.send("take long");
      const child = await pidFrom(join(folder, "child.pid"));
      const shell = await pidFrom(join(folder, "shell.pid"));
      await run.stop();
      await expect(run.finished).resolves.toEqual({ outcome: "stopped" });
      await until(() => !alive(child) && !alive(shell), 3000);
      expect((await run.steps()).at(-1)).toMatchObject({
        type: "end",
        outcome: "stopped",
      });
    });

    it("takes a second message after a stop and keeps the chat", async () => {
      world.model.script = "";
      await run.send("and once more");
      await expect(run.finished).resolves.toEqual({ outcome: "done" });
      // The model is sent the first message again, along with the new one.
      // Tools also make side requests of their own, with less in them.
      expect(
        world.model.requests.filter(
          (body) =>
            body.includes("and once more") && body.includes("do the task"),
        ),
      ).not.toEqual([]);
    });

    // The pretend tool says all at once.
    it.skipIf(kind === "pretend")(
      "gives the text that is still being written, and not as a step",
      async () => {
        let go = () => {};
        const after = new Promise<void>((done) => {
          go = done;
        });
        const seen = (await run.steps()).length;
        world.model.script = "";
        world.model.words = {
          first: "The first half is here,\n",
          after,
          second: "and this is the second.\n",
        };
        await run.send("write a text");
        await until(() => !!run.saying?.().includes("first half"), 10_000);
        expect(run.saying?.()).not.toContain("second");
        expect(kinds(await run.steps(seen))).not.toContain("text");
        go();
        await run.finished;
        world.model.words = { first: "ok", after, second: "" };
        expect(run.saying?.().trim()).toBe("");
        const text = (await run.steps(seen))
          .flatMap((step) => (step.type === "text" ? [step.text] : []))
          .join("");
        expect(text).toContain("first half");
        expect(text).toContain("second");
      },
    );

    it("goes on with another model in the same chat", async () => {
      world.model.script = "";
      const before = run.usage();
      const next = otherModelOf(world.tool);
      const used = await run.change?.(next);
      expect(used).toEqual(before);
      const asked = world.model.requests.length;
      await run.send("now with the other one");
      await expect(run.finished).resolves.toEqual({ outcome: "done" });
      const request = world.model.requests
        .slice(asked)
        .find((one) => one.includes("now with the other one")) as string;
      expect(JSON.parse(request).model).toBe(next.replace("fake/", ""));
      expect(request).toContain("do the task");
      const usage = run.usage();
      expect(usage?.model).toBe(next);
      // Only what came after the change is its own.
      expect(usage?.input).toBeGreaterThan(0);
      expect(usage?.output).toBeGreaterThan(0);
      expect(usage?.output).toBeLessThan(before?.output ?? 0);
    }, 30_000);

    it("loads missed steps after a new connection, none twice", async () => {
      const seen = (await run.steps()).length;
      world.model.script = "sleep 2; echo late";
      await run.send("answer late");
      await run.reconnect();
      await run.finished;
      const missed = await run.steps(seen);
      expect(missed[0]?.cursor).toBe(seen + 1);
      const commands = missed.filter(
        (step) => step.type === "command" && step.status === "done",
      );
      expect(commands).toHaveLength(1);
      expect(missed.filter((step) => step.type === "end")).toHaveLength(1);
      const all = await run.steps();
      // What was heard live is what is loaded later.
      expect(live).toEqual(all.slice((live[0]?.cursor ?? 1) - 1));
    });
  });
}
