// Finds out in which of four states a tool is, and remembers which version
// passed.
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { NotReady } from "../sandbox/ready.ts";
import { defaultSizes, listModels } from "./models.ts";
import { type Surroundings, startRun } from "./run.ts";
import {
  findTool,
  installSteps,
  signedIn,
  signInCommands,
  toolVersion,
} from "./tools.ts";
import type { ToolKey, ToolState } from "./types.ts";

export interface CheckOptions {
  /** Tries the closed space, before the tool gets a task. Throws if it fails. */
  spaceTest?: (tool: ToolKey) => Promise<void>;
  /** Time limits in milliseconds. */
  statusLimit?: number;
  taskLimit?: number;
  find?: typeof findTool;
  signedIn?: typeof signedIn;
}

const reasonOf = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

export function createChecker(
  around: Surroundings,
  options: CheckOptions = {},
) {
  const find = options.find ?? findTool;
  const isSignedIn = options.signedIn ?? signedIn;
  const asking = { env: around.env, limit: options.statusLimit ?? 15_000 };
  const file = join(around.data, "checked.json");

  type Passed = Partial<Record<ToolKey, { version: string; when: string }>>;
  const passed = async (): Promise<Passed> => {
    try {
      return JSON.parse(await readFile(file, "utf8"));
    } catch {
      return {};
    }
  };
  let writing: Promise<unknown> = Promise.resolve();
  const record = (tool: ToolKey, version?: string) => {
    const done = writing.then(async () => {
      const all = await passed();
      if (version) all[tool] = { version, when: new Date().toISOString() };
      else delete all[tool];
      await mkdir(around.data, { recursive: true });
      await writeFile(`${file}.new`, JSON.stringify(all), { mode: 0o600 });
      await rename(`${file}.new`, file);
    });
    writing = done.catch(() => {});
    return done;
  };

  async function tinyTask(tool: ToolKey, model: string) {
    const dir = join(around.data, "checks", randomUUID());
    const folder = join(dir, "folder");
    await mkdir(folder, { recursive: true, mode: 0o700 });
    try {
      await promisify(execFile)("git", ["init", "-q"], { cwd: folder });
      let timer: NodeJS.Timeout | undefined;
      const late = new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error("The tiny task took too long.")),
          options.taskLimit ?? 90_000,
        );
      });
      const starting = startRun(around, {
        tool,
        model,
        size: "small",
        folder,
        home: join(dir, "home"),
        text: "reply with the word ok",
      });
      try {
        const run = await Promise.race([starting, late]);
        const ended = await Promise.race([run.finished, late]);
        if (ended.outcome !== "done")
          throw new Error(ended.reason ?? "The tiny task did not finish.");
        const answer = (await run.steps())
          .map((step) => (step.type === "text" ? step.text : ""))
          .join("");
        if (!/\bok\b/i.test(answer))
          throw new Error("The tool did not answer the tiny task.");
      } finally {
        clearTimeout(timer);
        await starting.then((run) => run.close());
      }
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }

  async function state(tool: ToolKey): Promise<ToolState> {
    const path = await find(tool, around.env);
    if (!path) return { state: "not_installed", steps: installSteps[tool] };
    let version: string | undefined;
    try {
      version = await toolVersion(tool, path, asking);
      if (!(await isSignedIn(tool, path, asking)))
        return {
          state: "needs_sign_in",
          version,
          command: signInCommands[tool],
        };
      await options.spaceTest?.(tool);
      const listed = await listModels(around, tool);
      const small = defaultSizes(tool, listed).small;
      if (!small) throw new Error("The tool named no model.");
      await tinyTask(tool, small.model);
      return {
        state: "works",
        version,
        models: listed.map(({ key, name, about }) => ({ key, name, about })),
      };
    } catch (error) {
      return {
        state: "failed",
        ...(version ? { version } : {}),
        reason: reasonOf(error),
        ...(error instanceof NotReady && error.command
          ? {
              command: error.command,
              ...(error.why ? { why: error.why } : {}),
            }
          : {}),
      };
    }
  }

  return {
    async check(tool: ToolKey): Promise<ToolState> {
      const result = await state(tool);
      await record(tool, result.state === "works" ? result.version : undefined);
      return result;
    },
    /** An earlier version passed, and no check has failed since. */
    async passedBefore(tool: ToolKey): Promise<boolean> {
      return (await passed())[tool] !== undefined;
    },
    /** False until the installed version has passed the check. */
    async mayWork(tool: ToolKey): Promise<boolean> {
      const known = (await passed())[tool];
      const path = await find(tool, around.env);
      if (!known || !path) return false;
      try {
        return (await toolVersion(tool, path, asking)) === known.version;
      } catch {
        return false;
      }
    },
  };
}
