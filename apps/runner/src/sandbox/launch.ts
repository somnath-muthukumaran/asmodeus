// Gives every run a space of its own, made at its first start.
import { mkdir, mkdtemp } from "node:fs/promises";
import { join } from "node:path";
import { findTool, toolPrograms } from "../providers/tools.ts";
import type { Launch, RunPlace, ToolKey } from "../providers/types.ts";
import { trySpace } from "./attempts.ts";
import { signInPlace } from "./signin.ts";
import { createSpace, type Space } from "./space.ts";
import type { SpaceOptions } from "./types.ts";

/** What a run may reach, besides its own folder. */
export type Reach = Pick<
  SpaceOptions,
  "readOnly" | "toolchains" | "internet" | "protectedFiles" | "readsOutside"
>;

export function createSpaces(options: {
  data: string;
  env: NodeJS.ProcessEnv;
  reach: (run: RunPlace) => Reach;
}) {
  const { data, env, reach } = options;
  const spaces = new Map<string, Promise<Space>>();

  const make = async (tool: Parameters<Launch>[0], run: RunPlace) => {
    const path = await findTool(tool, env);
    if (!path || !env.HOME) throw new Error("The tool is not installed.");
    const parent = join(data, "spaces");
    await mkdir(parent, { recursive: true, mode: 0o700 });
    return createSpace({
      ...reach(run),
      tool,
      programs: await toolPrograms(tool, path),
      dir: await mkdtemp(join(parent, "s-")),
      home: run.home,
      folder: run.folder,
      signIn: signInPlace(tool, env.HOME),
    });
  };
  const launch: Launch = async (tool, run, args, given) => {
    let space = spaces.get(run.id);
    if (!space) {
      space = make(tool, run);
      spaces.set(run.id, space);
    }
    return (await space).launch(tool, run, args, given);
  };
  return {
    launch,
    /** Tries to break out, before a tool gets work. Throws if anything does. */
    test: (tool: ToolKey) => trySpace(tool, data),
    space: (id: string) => spaces.get(id),
    /** Ends everything of a run. */
    async ended(run: RunPlace) {
      const space = await spaces.get(run.id)?.catch(() => undefined);
      spaces.delete(run.id);
      await space?.close();
    },
  };
}
