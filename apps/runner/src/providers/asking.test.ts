// A tool that asks before it acts gets its answer from the runner. With a
// pretend tool that speaks this part of Claude Code's protocol.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { startRun } from "./run.ts";
import { createWorld, modelOf, until, type World } from "./testing/harness.ts";

let world: World;
beforeAll(async () => {
  world = await createWorld("pretend");
});
afterAll(() => world.model.close());

it("runs what is allowed and not what is refused, and says how full the chat is", async () => {
  const asked: unknown[] = [];
  const place = await world.newPlace();
  world.model.script = "touch made";
  let allow = false;
  const run = await startRun(world.around, {
    tool: "claude",
    model: modelOf("claude"),
    size: "small",
    ...place,
    text: "do the task",
    permit: async (one) => {
      asked.push(one);
      return allow ? { allow } : { allow, message: "Not here." };
    },
  });
  try {
    await expect(run.finished).resolves.toMatchObject({ outcome: "done" });
    expect(asked).toMatchObject([
      { name: "Bash", input: { command: "touch made" } },
    ]);
    expect(existsSync(join(place.folder, "made"))).toBe(false);

    allow = true;
    await run.send("again");
    await expect(run.finished).resolves.toMatchObject({ outcome: "done" });
    expect(existsSync(join(place.folder, "made"))).toBe(true);
    expect(run.context?.()?.used).toBeGreaterThan(0);
  } finally {
    await run.close();
  }
}, 60_000);

it("counts a tool that was ended before it named a number, and no other", async () => {
  world.model.script = "sleep 30";
  const run = await startRun(world.around, {
    tool: "claude",
    model: modelOf("claude"),
    size: "small",
    ...(await world.newPlace()),
    text: "do the task",
  });
  await until(async () =>
    (await run.steps()).some((step) => step.type === "command"),
  );
  await run.close();
  expect(run.usage()).toEqual({
    provider: "claude",
    model: modelOf("claude"),
    size: "small",
    input: 0,
    output: 0,
    howKnown: "not_known",
    coveredByPlan: false,
  });

  const refused = await startRun(
    {
      ...world.around,
      launch: (tool, place, args, env) => {
        if (args.length > 1) throw new Error("No space.");
        return world.around.launch(tool, place, args, env);
      },
    },
    {
      tool: "claude",
      model: modelOf("claude"),
      size: "small",
      ...(await world.newPlace()),
      text: "do the task",
    },
  );
  await refused.finished;
  expect(refused.usage()).toBeUndefined();
  await refused.close();
  expect(refused.usage()).toBeUndefined();
}, 60_000);
