// A whole run of a pretend tool, started by the runner inside a closed space.
import { execFileSync } from "node:child_process";
import { cp, mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startRun } from "../providers/run.ts";
import {
  alive,
  createWorld,
  until,
  type World,
} from "../providers/testing/harness.ts";
import type { Launch, Run } from "../providers/types.ts";
import { spaceReady } from "./ready.ts";
import { createSpace, type Space } from "./space.ts";

const ready = await spaceReady();
const title = ready.ready
  ? "a run in a closed space"
  : `a run in a closed space: NOT TESTED, ${ready.reason}`;

describe.skipIf(!ready.ready)(title, () => {
  let world: World;
  let run: Run;
  let space: Space | undefined;
  let ended = 0;

  beforeAll(async () => {
    world = await createWorld("pretend");
    const at = (path: string) => join(world.root, path);
    await mkdir(at("program"));
    await cp(
      fileURLToPath(
        new URL("../providers/testing/pretend.ts", import.meta.url),
      ),
      at("program/pretend.ts"),
    );
    await mkdir(at("space"));
    const launch: Launch = async (tool, place, args, env) => {
      space ??= await createSpace({
        tool,
        programs: [process.execPath],
        dir: at("space"),
        home: place.home,
        folder: place.folder,
        readOnly: [at("program")],
        toolchains: [dirname(dirname(process.execPath))],
        internet: "none",
        protectedFiles: [".env*"],
      });
      return space.launch(
        tool,
        place,
        [at("program/pretend.ts"), ...args],
        // The made-up model stands outside, where the library has its port.
        {
          ...env,
          ANTHROPIC_BASE_URL: world.model.url,
          PASEO_OPENCODE_BRIDGE_PORT: new URL(world.model.url).port,
        },
      );
    };
    world.model.script = `echo hello; echo TOKEN=${"aB3".repeat(9)}`;
    run = await startRun(
      {
        ...world.around,
        launch,
        ended: async () => {
          ended++;
          await space?.close();
        },
      },
      {
        tool: "claude",
        model: "pretend",
        size: "small",
        ...(await world.newPlace()),
        text: "do the task",
      },
    );
    await run.finished;
  }, 40_000);
  afterAll(async () => {
    await run?.close();
    world?.model.close();
  });

  it("works through the runner", async () => {
    await expect(run.finished).resolves.toEqual({ outcome: "done" });
    expect(await run.steps()).toContainEqual(
      expect.objectContaining({
        type: "command",
        output: expect.stringContaining("hello"),
      }),
    );
    // The command that names a key is covered as well as what it prints.
    const all = JSON.stringify(await run.steps());
    expect(all).not.toContain("aB3aB3");
    expect(all).toContain("TOKEN=[covered]");
  });

  it("stop ends the command, and the tool goes on", async () => {
    world.model.script = "sleep 61 & sleep 62";
    await run.send("take long");
    await until(() => sleeping().length === 2);
    const commands = sleeping();
    await run.stop();
    await until(() => !commands.some(alive), 5000);
    expect(await run.finished).toEqual({ outcome: "stopped" });
    world.model.script = "echo again";
    await run.send("go on");
    expect(await run.finished).toEqual({ outcome: "done" });
  }, 30_000);

  it("the end of the run closes the space once", async () => {
    await run.close();
    expect(ended).toBe(1);
    expect(await space?.left()).toEqual([]);
  }, 20_000);
});

function sleeping(): number[] {
  return execFileSync("ps", ["-axo", "pid,args"], { encoding: "utf8" })
    .split("\n")
    .filter((line) => /^\s*\d+ sleep 6[12]$/.test(line))
    .map((line) => Number.parseInt(line, 10));
}
