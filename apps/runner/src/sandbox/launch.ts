// Gives every run a space of its own, made at its first start.
import { existsSync } from "node:fs";
import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  realpath,
  rm,
  writeFile,
} from "node:fs/promises";
import { join } from "node:path";
import { findTool, toolPrograms } from "../providers/tools.ts";
import type { Launch, RunPlace, ToolKey } from "../providers/types.ts";
import { trySpace } from "./attempts.ts";
import { signInPlace } from "./signin.ts";
import { createSpace, endAll, type Space } from "./space.ts";
import type { SpaceOptions } from "./types.ts";

/** What a run may reach, besides its own folder. */
export type Reach = Pick<
  SpaceOptions,
  | "readOnly"
  | "toolchains"
  | "internet"
  | "protectedFiles"
  | "readsOutside"
  | "writesNothing"
  | "hosts"
  | "guard"
>;

export function createSpaces(options: {
  data: string;
  env: NodeJS.ProcessEnv;
  reach: (run: RunPlace) => Reach;
}) {
  const { data, env, reach } = options;
  const spaces = new Map<string, Promise<Space>>();
  const folders = new Map<string, string>();
  const parent = join(data, "spaces");

  const make = async (tool: Parameters<Launch>[0], run: RunPlace) => {
    const path = await findTool(tool, env);
    if (!path || !env.HOME) throw new Error("The tool is not installed.");
    await mkdir(parent, { recursive: true, mode: 0o700 });
    const dir = await realpath(await mkdtemp(join(parent, "s-")));
    folders.set(run.id, dir);
    const space = await createSpace({
      ...reach(run),
      tool,
      programs: await toolPrograms(tool, path),
      dir,
      home: run.home,
      folder: run.folder,
      signIn: signInPlace(tool, env.HOME),
    });
    // For the next runner, if this one is killed.
    await writeFile(join(dir, "home"), join(await realpath(run.home), "tmp"));
    return space;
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
      const dir = folders.get(run.id);
      folders.delete(run.id);
      if (dir) await rm(dir, { recursive: true, force: true });
    },
    /**
     * Ends what a runner left behind that was killed. Called before the first
     * run, while the homes of those runs are still there.
     */
    async endLeft() {
      for (const name of await readdir(parent).catch(() => [])) {
        const dir = join(await realpath(parent), name);
        const tmp = await readFile(join(dir, "home"), "utf8").catch(() => "");
        // Without the file nothing was started. On a Mac nothing can be asked
        // about a home that is gone, but it goes only after its programs.
        if (tmp && existsSync(tmp)) await endAll(dir, tmp);
        await rm(dir, { recursive: true, force: true });
      }
    },
  };
}
