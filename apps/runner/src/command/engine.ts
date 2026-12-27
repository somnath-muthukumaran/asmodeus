// The server and the runner of one data folder, for the command. They run only
// as long as the command does.
import { type ChildProcess, execFile, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { appendFileSync, existsSync } from "node:fs";
import { mkdir, readFile, realpath, writeFile } from "node:fs/promises";
import { delimiter, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import type { RunRecipe } from "@asmodeus/contracts";
import { createRunner, type Worker } from "../jobs/index.ts";
import type { ToolKey } from "../providers/types.ts";

const run = promisify(execFile);
const serverFolder = fileURLToPath(
  new URL("../../../server/", import.meta.url),
);
// Always the same, so that a second command cannot work on the same folder.
const address = "127.0.0.1:4710";

/** What was connected. Kept in the data folder. */
export interface Connected {
  app: string;
  repository: string;
  name: string;
  place: string;
  mainBranch: string;
  protectedFiles: string[];
  recipe: RunRecipe;
  /** The only tools that get work, in this order. */
  tools: ToolKey[];
}

export const readJson = async <T>(path: string) =>
  JSON.parse(await readFile(path, "utf8")) as T;
export const writeJson = (path: string, value: unknown) =>
  writeFile(path, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 });

export const connected = (data: string) => {
  const file = join(data, "connected.json");
  if (!existsSync(file))
    throw new Error("Nothing is connected in this folder yet.");
  return readJson<Connected>(file);
};

/** The folder of a Node that has npm, which the one of this program may not. */
export async function toolchains(): Promise<string[]> {
  for (const folder of (process.env.PATH ?? "").split(delimiter))
    if (existsSync(join(folder, "npm")) && existsSync(join(folder, "node")))
      return [dirname(await realpath(folder))];
  return [dirname(dirname(process.execPath))];
}

/** Builds the server and the helper that connects a repository. */
async function build(data: string) {
  const programs = join(data, "programs");
  await mkdir(programs, { recursive: true, mode: 0o700 });
  await run(
    "go",
    ["build", "-o", `${programs}/`, ".", "./internal/testkit/testapp"],
    { cwd: serverFolder },
  );
  return programs;
}

/** Connects a folder. `about` says how the app starts and is tested. */
export async function connect(data: string, folder: string, about: string) {
  if (existsSync(join(data, "connected.json")))
    throw new Error("Something is connected in this folder already.");
  const place = await realpath(folder);
  const { tools, ...more } = await readJson<{ tools: ToolKey[] }>(about);
  const git = async (...args: string[]) =>
    (await run("git", ["-C", place, ...args])).stdout.trim();
  const mainBranch = await git("branch", "--show-current");
  if (mainBranch !== "main") throw new Error("The branch has to be main.");
  const programs = await build(data);
  const file = join(data, "about.json");
  await writeJson(file, more);
  await mkdir(join(data, "server"), { recursive: true, mode: 0o700 });
  const { stdout } = await run(join(programs, "testapp"), [
    join(data, "server"),
    place,
    await git("rev-parse", "HEAD"),
    file,
  ]);
  const { app, repository, recipe } = JSON.parse(stdout);
  await writeJson(join(data, "connected.json"), {
    app,
    repository,
    recipe,
    name: "web",
    place,
    mainBranch,
    protectedFiles: [".env*"],
    tools,
  } satisfies Connected);
}

export class Refused extends Error {}

/** Starts the server, and the runner when there is work to do. */
export async function startEngine(
  data: string,
  options: { work: boolean; log: (text: string) => void },
) {
  const known = await connected(data);
  const programs = await build(data);
  const child: ChildProcess = spawn(join(programs, "server"), [], {
    env: { ASMODEUS_DATA: join(data, "server"), ASMODEUS_ADDRESS: address },
    stdio: ["ignore", "pipe", "pipe"],
    // Ctrl-C ends the runner first, so that it can save its work.
    detached: true,
  });
  let problem = "";
  child.stderr?.on("data", (chunk) => {
    problem = `${problem}${chunk}`.slice(-2000);
  });
  const gone = new Promise<void>((done) => child.once("close", () => done()));
  await new Promise<void>((done, failed) => {
    child.stdout?.once("data", () => done());
    child.once("error", failed);
    void gone.then(() =>
      failed(
        new Error(
          /address already in use/.test(problem)
            ? "Another ticket command is running. End it first."
            : `The server ended: ${problem}`,
        ),
      ),
    );
  });
  const session = () => readFile(join(data, "server", "session"), "utf8");
  const ask = async <T>(path: string, body?: unknown): Promise<T> => {
    const response = await fetch(`http://${address}${path}`, {
      method: body === undefined ? "GET" : "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${(await session()).trim()}`,
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const answer = (await response.json()) as { message: string };
    if (!response.ok) throw new Refused(answer.message);
    return answer as unknown as T;
  };
  let worker: Worker | undefined;
  if (options.work)
    try {
      const chain = await toolchains();
      worker = await createRunner({
        data: join(data, "runner"),
        env: process.env,
        url: `http://${address}`,
        session,
        versions: { base: "1", skills: "1", rules: "1" },
        computer: "this computer",
        most: 2,
        order: () => known.tools,
        toolchains: async () => chain,
        log: options.log,
        // What an agent did, to find out why something went wrong.
        heard: ({ job, stageRun }, step) =>
          appendFileSync(
            join(data, "steps.jsonl"),
            `${JSON.stringify({ at: new Date(), stage: stageRun.stage, job: job.id, ...step })}\n`,
            { mode: 0o600 },
          ),
        repository: async () => ({
          id: known.repository,
          name: known.name,
          place: known.place,
          mainBranch: known.mainBranch,
          protectedFiles: known.protectedFiles,
        }),
      });
    } catch (error) {
      child.kill("SIGTERM");
      await gone;
      throw error;
    }
  return {
    known,
    ask,
    command: <T>(name: string, body: object) =>
      ask<T>(`/commands/${name}`, { commandId: randomUUID(), ...body }),
    /** Rejects when the server or the runner cannot go on. */
    broken: Promise.race([
      gone.then(() => {
        throw new Error(`The server ended. ${problem}`);
      }),
      worker?.stopped ?? new Promise<never>(() => {}),
    ]),
    working: () => worker?.working().length ?? 0,
    async close() {
      await worker?.close();
      child.kill("SIGTERM");
      await gone;
    },
  };
}
export type Engine = Awaited<ReturnType<typeof startEngine>>;
