// Runs the sample tasks with real tools: did a changed text, model or rule make
// the agents better or worse? `pnpm --filter @asmodeus/runner samples`
import { execFile } from "node:child_process";
import {
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs, promisify } from "node:util";
import { createTools } from "../jobs/index.ts";
import { toolKeys } from "../providers/index.ts";
import type { Effort, ToolKey } from "../providers/types.ts";
import { agents } from "./agents.ts";
import { report } from "./report.ts";
import {
  type Agent,
  budget,
  type Entry,
  keep,
  marks,
  run,
  type Texts,
  ToolFailed,
} from "./run.ts";
import { sorting } from "./sorting.ts";

const scores = fileURLToPath(new URL("./scores.json", import.meta.url));
const server = fileURLToPath(new URL("../../../server/", import.meta.url));

const { values } = parseArgs({
  // pnpm passes the dashes on that stand before the options.
  args: process.argv.slice(2).filter((one) => one !== "--"),
  options: {
    texts: { type: "string" },
    old: { type: "string" },
    worker: {
      type: "string",
      default: "opencode:opencode-go/deepseek-v4.1-flash",
    },
    judge: { type: "string", default: "codex:gpt-6-luna" },
    effort: { type: "string" },
    only: { type: "string" },
    data: { type: "string" },
    "limit-tokens": { type: "string", default: "2000000" },
    "limit-usd": { type: "string", default: "2" },
    times: { type: "string", default: "1" },
    again: { type: "boolean", default: false },
    keep: { type: "boolean", default: false },
  },
});

// A path is meant from where the command was typed.
const from = (path: string) =>
  resolve(process.env.INIT_CWD ?? process.cwd(), path);
const read = async <T>(path: string) => {
  const text = await readFile(path, "utf8");
  try {
    return JSON.parse(text) as T;
  } catch {
    // The message of the parser would quote the file.
    throw new Error(`${path} is not JSON.`);
  }
};

function stop(message: string): never {
  console.error(message);
  process.exit(2);
}
const number = (name: "limit-tokens" | "limit-usd" | "times") => {
  const n = Number(values[name]);
  if (!(n > 0)) stop(`--${name} has to be a number above 0.`);
  return n;
};
const which = (value: string) => {
  const [tool, ...model] = value.split(":");
  if (!toolKeys.includes(tool as ToolKey) || !model.length)
    stop(`“${value}” has to be tool:model, with ${toolKeys.join(", ")}.`);
  return { tool: tool as ToolKey, model: model.join(":") };
};

const only = values.only?.split(",");
for (const one of only ?? [])
  if (!(one in marks))
    stop(`--only knows ${Object.keys(marks).join(", ")}, not “${one}”.`);
const effort = values.effort as Effort | undefined;
if (effort && !["low", "medium", "high"].includes(effort))
  stop("--effort is low, medium or high.");
const times = Math.ceil(number("times"));
const spent = budget(number("limit-tokens"), number("limit-usd"));
const chosen = { worker: which(values.worker), judge: which(values.judge) };

/** The texts hold the base instructions: in a private file only, and gone. */
async function textsNow(): Promise<Texts> {
  const folder = await mkdtemp(join(tmpdir(), "texts-"));
  try {
    const file = join(folder, "texts.json");
    await promisify(execFile)("go", ["run", "./internal/testkit/texts", file], {
      cwd: server,
    });
    return await read<Texts>(file);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

const texts = values.texts
  ? await read<Texts>(from(values.texts))
  : await textsNow();
const kept = await read<Entry[]>(scores);
const old = values.old ? await read<Entry[] | Texts>(from(values.old)) : kept;

if (values.data) await mkdir(from(values.data), { recursive: true });
const data = await realpath(
  values.data ? from(values.data) : await mkdtemp(join(tmpdir(), "samples-")),
);
const { tools, providers } = createTools({ data, env: process.env });

const agent = ({ tool, model }: ReturnType<typeof which>): Agent => ({
  model: `${tool}:${model}`,
  async ask(task) {
    const started = Date.now();
    const work = await tools.start(
      {
        tool,
        model,
        size: task.size,
        effort: task.effort,
        folder: task.folder,
        home: task.home,
        text: task.text,
        ...(task.tools
          ? {}
          : {
              noTools: true,
              permit: async () => ({
                allow: false as const,
                message: "Only answer.",
              }),
            }),
      },
      {
        readOnly: task.readOnly,
        protectedFiles: [],
        internet: "none",
        toolchains: task.tools ? [dirname(dirname(process.execPath))] : [],
      },
    );
    const halt = () => void work.stop().catch(() => {});
    task.signal.addEventListener("abort", halt, { once: true });
    try {
      if (task.signal.aborted) halt();
      const turn = async (after: number) => {
        const ended = await work.finished;
        if (ended.outcome !== "done" || task.signal.aborted)
          throw new ToolFailed(
            task.signal.aborted
              ? "It took too long."
              : (ended.reason ?? "The tool did not finish."),
            work.usage(),
          );
        const steps = await work.steps();
        return {
          count: steps.length,
          text: steps
            .slice(after)
            .flatMap((s) => (s.type === "text" ? [s.text] : []))
            .join("\n"),
        };
      };
      let said = await turn(0);
      const more = task.again?.(said.text);
      if (more) {
        await work.send(more);
        said = await turn(said.count);
      }
      const usage = work.usage();
      return {
        text: said.text,
        seconds: (Date.now() - started) / 1000,
        ...(usage ? { usage } : {}),
      };
    } finally {
      task.signal.removeEventListener("abort", halt);
      await work.close();
    }
  },
});

let code = 2;
try {
  await tools.endLeft();
  const samples = [...sorting, ...agents].filter(
    (one) => !only || only.includes(one.group),
  );
  const needed = [
    chosen.worker.tool,
    ...(samples.some((one) => one.judged) ? [chosen.judge.tool] : []),
  ];
  for (const tool of new Set(needed)) {
    const state = await providers.check(tool);
    if (state.state === "needs_sign_in")
      throw new Error(`${tool} is not signed in. Run: ${state.command}`);
    if (state.state === "not_installed")
      throw new Error(`${tool} is not installed: ${state.steps.join(", ")}`);
    if (state.state === "failed")
      throw new Error(`${tool} does not work here: ${state.reason}`);
  }
  const options = {
    worker: agent(chosen.worker),
    judge: agent(chosen.judge),
    dir: join(data, "samples"),
    env: process.env,
    budget: spent,
    kept,
    times,
    ...(effort ? { effort } : {}),
  };
  const now = await run(samples, texts, { ...options, again: values.again });
  // With the texts from before, those are tried in the same way.
  const before = Array.isArray(old)
    ? old
    : (await run(samples, old, options)).entries;
  const made = report(now.entries, before, now.skipped);
  console.log(made.text);
  console.log(
    `Spent: ${spent.tokens} tokens outside the cache, $${spent.usd.toFixed(3)} named by the tools.`,
  );
  code = made.code;
  if (values.keep) {
    await writeFile(
      scores,
      `${JSON.stringify(keep(kept, now.entries), null, 2)}\n`,
    );
    // In the form that the checks of the code want.
    await promisify(execFile)("pnpm", [
      "exec",
      "biome",
      "format",
      "--write",
      scores,
    ]).catch(() => console.error("scores.json still has to be formatted."));
  }
} catch (error) {
  console.error((error as Error).message);
} finally {
  if (!values.data) await rm(data, { recursive: true, force: true });
}
process.exit(code);
