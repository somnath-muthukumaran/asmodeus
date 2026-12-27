import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { DaemonClient } from "@getpaseo/client/internal/daemon-client";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { startRun } from "./run.ts";
import {
  alive,
  createWorld,
  modelOf,
  until,
  type World,
} from "./testing/harness.ts";

let world: World;
beforeAll(async () => {
  world = await createWorld("pretend");
});
afterAll(() => world.model.close());

const options = async () => ({
  tool: "claude" as const,
  model: modelOf("claude"),
  size: "small" as const,
  ...(await world.newPlace()),
  text: "do the task",
});

it("starts nothing when the start is refused", async () => {
  const run = await startRun(
    {
      ...world.around,
      launch: () => {
        throw new Error("No closed space here.");
      },
    },
    await options(),
  );
  await expect(run.finished).resolves.toEqual({
    outcome: "failed",
    reason: "No closed space here.",
  });
  await expect(run.steps()).resolves.toMatchObject([
    { type: "error", message: "No closed space here." },
    { type: "end", outcome: "failed" },
  ]);
  expect(world.model.requests).toEqual([]);
  expect(existsSync(join(world.around.data, "runs"))).toBe(false);
});

it("fails with the reason when a later start is refused", async () => {
  const run = await startRun(
    {
      ...world.around,
      launch: (tool, place, args, env) => {
        if (args.length > 1) throw new Error("The space could not be closed.");
        return world.around.launch(tool, place, args, env);
      },
    },
    await options(),
  );
  await expect(run.finished).resolves.toEqual({
    outcome: "failed",
    reason: "The space could not be closed.",
  });
  expect(world.model.requests).toEqual([]);
  await run.close();
}, 30_000);

it("refuses a home that is not new", async () => {
  const chosen = await options();
  await mkdir(chosen.home);
  await writeFile(join(chosen.home, "old"), "");
  const run = await startRun(world.around, chosen);
  await expect(run.finished).resolves.toMatchObject({
    outcome: "failed",
    reason: "The home for a run must be new and empty.",
  });
});

it("does not take a late end of a stopped turn for the end of the next", async () => {
  type Stream = { payload: { event: { type: string } } };
  let canceled: Stream | undefined;
  let hear: (message: Stream) => void = () => {};
  const on = DaemonClient.prototype.on as (
    this: DaemonClient,
    name: string,
    listener: (message: Stream) => void,
  ) => () => void;
  const spy = vi
    .spyOn(DaemonClient.prototype, "on")
    .mockImplementation(function (this: DaemonClient, ...given: unknown[]) {
      const [name, listener] = given as [string, typeof hear];
      if (name !== "agent_stream") return on.call(this, name, listener);
      hear = listener;
      return on.call(this, name, (message) => {
        if (message.payload.event.type === "turn_canceled") canceled = message;
        listener(message);
      });
    } as typeof DaemonClient.prototype.on);
  try {
    const chosen = await options();
    const run = await startRun(world.around, chosen);
    await run.finished;
    world.model.script = "touch began; sleep 60";
    await run.send("take long");
    await until(() => existsSync(join(chosen.folder, "began")), 10_000);
    await run.stop();
    const late = {
      payload: {
        ...canceled?.payload,
        event: { ...canceled?.payload.event, type: "turn_completed" },
      },
    };
    hear(late);
    const steps = await run.steps();
    expect(steps.at(-1)).toMatchObject({ type: "end", outcome: "stopped" });

    world.model.script = "sleep 1; touch ended";
    await run.send("and once more");
    hear(late);
    await expect(run.finished).resolves.toEqual({ outcome: "done" });
    expect(existsSync(join(chosen.folder, "ended"))).toBe(true);
    await run.close();
  } finally {
    world.model.script = "";
    spy.mockRestore();
  }
}, 30_000);

it("leaves no process behind when the runner is killed", async () => {
  const runner = spawn(
    process.execPath,
    [fileURLToPath(new URL("./testing/runner-process.ts", import.meta.url))],
    { stdio: ["ignore", "pipe", "inherit"] },
  );
  const line = await new Promise<string>((resolve, reject) => {
    createInterface({ input: runner.stdout }).once("line", resolve);
    runner.once("exit", () => reject(new Error("The runner ended early.")));
  });
  const started: number[] = JSON.parse(line);
  // The service, the start program, the tool, the shell and two sleeps.
  expect(started.filter(alive).length).toBeGreaterThanOrEqual(5);
  runner.kill("SIGKILL");
  await until(() => !started.some(alive), 10_000);
}, 30_000);
