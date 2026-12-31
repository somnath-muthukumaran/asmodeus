// A made-up world for tests: its own home, a made-up model, no sign-in and no
// network. No tool is ever started with the person's home.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { chmod, mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { delimiter, join, sep } from "node:path";
import { fileURLToPath } from "node:url";
import type { Surroundings } from "../run.ts";
import { findTool } from "../tools.ts";
import type { Launch, Run, ToolKey } from "../types.ts";
import { type MadeUpModel, startModel } from "./model.ts";

export type Kind = ToolKey | "pretend";

/** The program of a real tool on this computer, if it is installed. */
export const installed = async (tool: ToolKey) =>
  findTool(tool, { HOME: homedir(), PATH: process.env.PATH });

export interface World {
  root: string;
  tool: ToolKey;
  program: string;
  model: MadeUpModel;
  around: Surroundings;
  /** Every start the tests' own start function was asked for. */
  starts: { args: string[]; env: Record<string, string> }[];
  newPlace(): Promise<{ folder: string; home: string }>;
}

export async function program(
  path: string,
  lines: string[] | string,
): Promise<string> {
  await writeFile(
    path,
    typeof lines === "string" ? lines : `#!/bin/sh\n${lines.join("\n")}\n`,
  );
  await chmod(path, 0o755);
  return path;
}

const node = `'${process.execPath}'`;
const pretend = fileURLToPath(new URL("./pretend.ts", import.meta.url));

export async function createWorld(kind: Kind): Promise<World> {
  const root = await mkdtemp(join(tmpdir(), "providers-"));
  const model = await startModel();
  const bin = join(root, "bin");
  const person = join(root, "person");
  await mkdir(bin);
  await mkdir(person);
  // No tool may look into the keychain of the computer.
  await program(join(bin, "security"), ["exit 44"]);
  const tool: ToolKey = kind === "pretend" ? "claude" : kind;
  const real = kind === "pretend" ? undefined : await installed(tool);
  const path =
    kind === "pretend"
      ? await program(join(bin, "claude"), [`exec ${node} '${pretend}' "$@"`])
      : (real as string);

  const env = {
    HOME: person,
    PATH: [bin, "/usr/bin", "/bin"].join(delimiter),
    USER: "tester",
    HTTP_PROXY: "http://127.0.0.1:9",
    HTTPS_PROXY: "http://127.0.0.1:9",
    NO_PROXY: "127.0.0.1,localhost",
    OPENCODE_DISABLE_MODELS_FETCH: "1",
  };
  const starts: World["starts"] = [];
  const fake = `${model.url}/v1`;

  const launch: Launch = async (_tool, run, args, given) => {
    if (given.HOME !== run.home || !run.home.startsWith(root + sep))
      throw new Error("Refused: the home is not the made-up one.");
    const own: Record<string, string> = {
      ...given,
      PATH: env.PATH,
      USER: "tester",
      LOGNAME: "tester",
      HTTP_PROXY: env.HTTP_PROXY,
      HTTPS_PROXY: env.HTTPS_PROXY,
      NO_PROXY: env.NO_PROXY,
    };
    let extra: string[] = [];
    if (tool === "claude") {
      own.ANTHROPIC_BASE_URL = model.url;
      own.ANTHROPIC_API_KEY = "made-up";
    } else if (tool === "codex" && args[0] === "app-server") {
      own.MADE_UP_KEY = "made-up";
      extra = [
        'model="made-up"',
        'model_provider="fake"',
        `model_providers.fake={name="fake",base_url="${fake}",wire_api="responses",env_key="MADE_UP_KEY"}`,
      ].flatMap((line) => ["-c", line]);
    } else if (tool === "opencode") {
      own.OPENCODE_DISABLE_MODELS_FETCH = "1";
      own.OPENCODE_CONFIG = join(root, "opencode-fake.json");
      await writeFile(
        own.OPENCODE_CONFIG,
        JSON.stringify({
          provider: {
            fake: {
              npm: "@ai-sdk/openai-compatible",
              name: "fake",
              options: { baseURL: fake, apiKey: "made-up" },
              models: {
                "made-up": { name: "made-up" },
                "made-up-2": { name: "made-up-2" },
              },
            },
          },
          model: "fake/made-up",
        }),
      );
    }
    starts.push({ args, env: own });
    return { command: path, args: [...args, ...extra], env: own };
  };

  let places = 0;
  return {
    root,
    tool,
    program: path,
    model,
    around: { data: join(root, "data"), launch, env },
    starts,
    async newPlace() {
      const dir = join(root, `run-${++places}`);
      const folder = join(dir, "folder");
      await mkdir(folder, { recursive: true });
      execFileSync("git", ["init", "-q"], { cwd: folder });
      return { folder, home: join(dir, "home") };
    },
  };
}

/** Another model of the same tool. */
export const otherModelOf = (tool: ToolKey) =>
  ({
    claude: "claude-sonnet-4-5",
    codex: "made-up-2",
    opencode: "fake/made-up-2",
  })[tool];

export const modelOf = (tool: ToolKey) =>
  ({
    claude: "claude-haiku-4-5",
    codex: "made-up",
    opencode: "fake/made-up",
  })[tool];

export const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    if (process.platform !== "linux") return true;
    // One that has ended can stay in the list until its parent asks about it.
    return !/^\d+ \(.*\) Z/s.test(readFileSync(`/proc/${pid}/stat`, "utf8"));
  } catch {
    return false;
  }
};

export async function until(
  what: () => boolean | Promise<boolean>,
  limit = 20_000,
): Promise<void> {
  const end = Date.now() + limit;
  while (!(await what())) {
    if (Date.now() > end) throw new Error("It did not happen in time.");
    await new Promise((done) => setTimeout(done, 100));
  }
}

export const pidFrom = async (file: string) => {
  await until(
    async () => existsSync(file) && (await readFile(file)).length > 1,
  );
  return Number(await readFile(file, "utf8"));
};

export const kinds = (steps: Awaited<ReturnType<Run["steps"]>>) =>
  steps.map((step) => step.type);
