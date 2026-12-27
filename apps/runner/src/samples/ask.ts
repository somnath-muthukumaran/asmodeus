// How the samples and the command for tickets ask a real tool.
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import type { Tools } from "../jobs/worker.ts";
import type { ToolKey } from "../providers/types.ts";
import { type Agent, type Texts, ToolFailed } from "./run.ts";

const server = fileURLToPath(new URL("../../../server/", import.meta.url));

export interface Which {
  tool: ToolKey;
  model: string;
}

/** The texts hold the base instructions: in a private file only, and gone. */
export async function textsNow(): Promise<Texts> {
  const folder = await mkdtemp(join(tmpdir(), "texts-"));
  try {
    const file = join(folder, "texts.json");
    await promisify(execFile)("go", ["run", "./internal/testkit/texts", file], {
      cwd: server,
    });
    return JSON.parse(await readFile(file, "utf8")) as Texts;
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

/** Asks a real tool, each time in a new closed space. */
export const asker =
  (tools: Tools) =>
  ({ tool, model }: Which): Agent => ({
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
